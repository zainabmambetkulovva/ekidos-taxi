import { prisma, io } from '../server';
import { getCommissionAmount, calculateDistance } from './tariff';
import { isDriverAppVisible } from './presence';
import { pushNewOrder } from './webpush';

/**
 * Заказ логикасы бир жерде:
 *  - dispatchOrder: заказды водительге толук экранда жиберүү (20 сек), кабыл албаса — кийинкисине
 *  - acceptOrder:   атомдук кабыл алуу + баланстан 12/14 сом дароо чегерүү
 *  - completeOrder: заказды бүтүрүү, водительди кайра ONLINE кылуу
 *
 * Позывной менен берилген заказ (targetDriverId) ЭЧ КАЧАН башка водительге кетпейт.
 */

// Водитель тууралуу коопсуз талаалар (пароль, паспорт ж.б. жиберилбейт)
export const SAFE_DRIVER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  phone: true,
  callsign: true,
  status: true,
  latitude: true,
  longitude: true,
  vehicle: true,
} as const;

const ACTIVE_STATUSES = ['ASSIGNED', 'IN_PROGRESS'];
const OFFER_SECONDS = 20;
const NEAR_THRESHOLD_KM = 5;
// Бардык водительдер четке каккандан кийин кайра сунуштоого чейин күтүү
const RETRY_COOLDOWN_MS = 30_000;

// ===== DISPATCH ENGINE =====

interface DispatchState {
  timeout: NodeJS.Timeout | null;
  tried: Set<string>;
  currentDriverId: string | null;
  // Азыркы сунуш: водитель кайра туташканда кайра жиберүү үчүн
  currentOffer: any | null;
  offerExpiresAt: number;
  offerNext: () => Promise<void>;
}

const activeDispatches = new Map<string, DispatchState>();
const exhaustedAt = new Map<string, number>();
const notifiedNoDriver = new Set<string>();

export function stopDispatch(orderId: string) {
  const state = activeDispatches.get(orderId);
  if (state?.timeout) clearTimeout(state.timeout);
  activeDispatches.delete(orderId);
  exhaustedAt.delete(orderId);
  notifiedNoDriver.delete(orderId);
}

/** Водительдин телефону азыр сервер менен байланыштабы (колдонмо ачыкпы) */
export function isDriverConnected(driverId: string): boolean {
  const room = io.sockets.adapter.rooms.get(`driver:${driverId}`);
  return !!room && room.size > 0;
}

/**
 * Водитель кайра туташты (чалуу бүттү / колдонмого кайтты).
 * Ага азыр сунушталып жаткан заказ болсо — калган убактысы менен кайра көрсөтөбүз.
 * Болбосо күтүп турган заказдар 5 секунд ичинде кайра сунушталсын деп күтүүнү алып салабыз.
 */
export function onDriverConnected(driverId: string, emit: (event: string, data: any) => void) {
  for (const state of activeDispatches.values()) {
    if (state.currentDriverId !== driverId || !state.currentOffer) continue;
    const remaining = Math.floor((state.offerExpiresAt - Date.now()) / 1000);
    if (remaining >= 3) {
      emit('order:incoming', { ...state.currentOffer, timeoutSeconds: remaining });
      return;
    }
  }
  exhaustedAt.clear();
}

async function getBusyDriverIds(): Promise<Set<string>> {
  const rows = await prisma.order.findMany({
    where: { status: { in: ACTIVE_STATUSES } },
    select: { driverId: true },
  });
  return new Set(rows.map(r => r.driverId).filter(Boolean) as string[]);
}

async function getCandidates(order: any) {
  // Позывной менен берилген заказ — ошол водитель ГАНА, линияда болбосо да (диспетчер аны тандады)
  const where: any = order.targetDriverId
    ? { id: order.targetDriverId, accountStatus: 'ACTIVE' }
    : { status: 'ONLINE', accountStatus: 'ACTIVE' };

  const [drivers, busy] = await Promise.all([
    prisma.driver.findMany({
      where,
      select: { id: true, firstName: true, lastName: true, latitude: true, longitude: true, callsign: true },
    }),
    getBusyDriverIds(),
  ]);

  return drivers
    .filter(d => !busy.has(d.id))
    .map(d => {
      let distance = 999;
      if (d.latitude && d.longitude && order.pickupLat && order.pickupLng) {
        distance = calculateDistance(d.latitude, d.longitude, order.pickupLat, order.pickupLng);
      }
      return { ...d, distance };
    })
    .sort((a, b) => a.distance - b.distance);
}

function notifyNoDriverOnce(order: any, message: string) {
  if (notifiedNoDriver.has(order.id)) return;
  notifiedNoDriver.add(order.id);
  io.to('admin-room').emit('notification', {
    title: order.targetDriverId ? '⚠️ Водитель кабыл алган жок' : 'Водитель табылган жок',
    message,
    type: 'no_drivers',
  });
}

/** Заказды водительдерге сунуштоо чынжырын баштайт (эгер азыр иштеп жатпаса). */
export async function dispatchOrder(order: any, excludeDriverIds: string[] = []) {
  if (activeDispatches.has(order.id)) return;
  const cooldownStart = exhaustedAt.get(order.id);
  if (cooldownStart && Date.now() - cooldownStart < RETRY_COOLDOWN_MS) return;

  const state: DispatchState = {
    timeout: null, tried: new Set(excludeDriverIds), currentDriverId: null,
    currentOffer: null, offerExpiresAt: 0, offerNext: async () => {},
  };
  activeDispatches.set(order.id, state);
  exhaustedAt.delete(order.id);

  const offerNext = async () => {
    if (activeDispatches.get(order.id) !== state) return;
    try {
      const fresh = await prisma.order.findUnique({ where: { id: order.id } });
      if (!fresh || fresh.status !== 'PENDING') {
        stopDispatch(order.id);
        return;
      }

      const candidates = (await getCandidates(fresh)).filter(c => !state.tried.has(c.id));
      // Колдонмосу азыр ачык водительдерге биринчи сунушталат. Телефону убактылуу байланышсыз
      // (чалуу, башка колдонмо) водительдер да линияда калат — аларга кезек башкалардан кийин келет.
      const connected = candidates.filter(c => isDriverConnected(c.id));
      const base = connected.length > 0 ? connected : candidates;
      const near = base.filter(c => c.distance <= NEAR_THRESHOLD_KM);
      const pool = near.length > 0 ? near : base;

      if (pool.length === 0) {
        activeDispatches.delete(order.id);
        // Сунуш берилип четке кагылса гана күтөбүз; эч ким жок болсо — 5 сек кийин кайра текшерилет
        if (state.tried.size > 0) exhaustedAt.set(order.id, Date.now());
        notifyNoDriverOnce(
          fresh,
          fresh.targetDriverId
            ? `#${fresh.orderNumber} — позывной боюнча водитель азыр кабыл ала албайт. Заказ ошол водительде күтүүдө.`
            : `#${fresh.orderNumber} — бош водитель жок, кайра аракет кылынат`,
        );
        return;
      }

      const selected = pool[Math.floor(Math.random() * pool.length)];
      state.tried.add(selected.id);
      state.currentDriverId = selected.id;

      state.currentOffer = {
        ...fresh,
        assignedDriverId: selected.id,
        distanceMeters: selected.distance < 999 ? Math.round(selected.distance * 1000) : 0,
        timeoutSeconds: OFFER_SECONDS,
      };
      state.offerExpiresAt = Date.now() + OFFER_SECONDS * 1000;
      io.to(`driver:${selected.id}`).emit('order:incoming', state.currentOffer);
      // Колдонмо экранда ачык эмес (башка колдонмодо / экран өчүк) — телефонго уведомление
      if (!isDriverAppVisible(selected.id)) {
        pushNewOrder(selected.id, fresh, OFFER_SECONDS + 5).catch(e => console.error('pushNewOrder error:', e));
      }
      // Байланышы жок водительге кайталап аракет кылганда админди билдирүү менен толтурбайбыз
      if (isDriverConnected(selected.id)) io.to('admin-room').emit('notification', {
        title: fresh.targetDriverId ? '🎯 Заказ жөнөтүлдү' : 'Заказ жөнөтүлдү',
        message: `#${fresh.orderNumber} → ${selected.callsign ? `${selected.callsign} ` : ''}${selected.firstName} — ${OFFER_SECONDS} сек`,
        type: 'auto_assigned',
      });

      state.timeout = setTimeout(() => {
        if (activeDispatches.get(order.id) !== state) return;
        state.timeout = null;
        io.to(`driver:${selected.id}`).emit('order:expired', { orderId: order.id });
        offerNext();
      }, OFFER_SECONDS * 1000);
    } catch (e) {
      console.error('dispatch error:', e);
      activeDispatches.delete(order.id);
    }
  };

  state.offerNext = offerNext;
  await offerNext();
}

/** Водитель "Отклонить" басты — 20 сек күтпөй дароо кийинкисине. */
export function rejectOffer(orderId: string, driverId: string) {
  const state = activeDispatches.get(orderId);
  if (!state || state.currentDriverId !== driverId) return;
  if (state.timeout) clearTimeout(state.timeout);
  state.timeout = null;
  state.currentDriverId = null;
  state.currentOffer = null;
  state.offerNext();
}

let lastDispatchErrorLog = 0;

/** Ар 5 секундда: PENDING заказдарды бош водительдерге кайра сунуштайт. */
export async function dispatchPendingOrders() {
  try {
    const pending = await prisma.order.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
    });
    for (const order of pending) {
      if (!activeDispatches.has(order.id)) dispatchOrder(order);
    }
  } catch (e) {
    // Ката ар 5 секундда кайталанбасын — мүнөтүнө бир жолу гана жазабыз
    const now = Date.now();
    if (now - lastDispatchErrorLog > 60_000) {
      lastDispatchErrorLog = now;
      console.error('dispatchPendingOrders error:', (e as any)?.code || '', (e as any)?.message?.split('\n').filter(Boolean).pop());
    }
  }
}

// ===== ACCEPT =====

// tsconfig strict:false — discriminated union иштебейт, ошондуктан жалпак тип
interface ActionResult {
  ok: boolean;
  order?: any;
  balance?: number;
  status?: number;
  body?: any;
}

const fail = (status: number, body: any): ActionResult => ({ ok: false, status, body });

const TAKEN_ERROR = 'Заказ башка водитель тарабынан алынган';

function lowBalanceBody(required: number, current: number) {
  return {
    error: `Балансыңыз жетишсиз. Кеминде ${required} сом болушу керек. Азыр: ${current} сом`,
    balanceLow: true,
    required,
    current,
  };
}

/**
 * Водитель заказды кабыл алат.
 * Комиссия (07:00–00:00 — 12 сом, 00:00–07:00 — 14 сом) ДАРОО балансынан алынат.
 */
export async function acceptOrder(orderId: string, driverId: string): Promise<ActionResult> {
  if (!orderId || !driverId) return fail(400, { error: 'orderId жана driverId керек' });

  const [order, driver, activeOrder] = await Promise.all([
    prisma.order.findUnique({ where: { id: orderId }, select: { id: true, status: true, price: true, targetDriverId: true } }),
    prisma.driver.findUnique({ where: { id: driverId }, select: { id: true, balance: true } }),
    prisma.order.findFirst({ where: { driverId, status: { in: ACTIVE_STATUSES } }, select: { id: true } }),
  ]);

  if (!order) return fail(404, { error: 'Order not found' });
  if (!driver) return fail(404, { error: 'Driver not found' });
  if (order.status !== 'PENDING') return fail(400, { error: TAKEN_ERROR });
  if (order.targetDriverId && order.targetDriverId !== driverId) {
    return fail(403, { error: 'Бул заказ диспетчер тарабынан башка водительге (позывной) берилген' });
  }
  if (activeOrder) return fail(400, { error: 'Алгачкы заказды бүтүрүңүз, анан жаңы заказ алыңыз' });

  const commission = getCommissionAmount();
  if ((driver.balance || 0) < commission) return fail(400, lowBalanceBody(commission, driver.balance));

  // 1) Заказды атомдук түрдө ээлөө — эки водитель бир заказды ала албайт
  const claimed = await prisma.order.updateMany({
    where: { id: orderId, status: 'PENDING', OR: [{ targetDriverId: null }, { targetDriverId: driverId }] },
    data: {
      driverId,
      status: 'ASSIGNED',
      assignedAt: new Date(),
      companyCommission: commission,
      driverEarning: Math.max(0, (order.price || 0) - commission),
    },
  });
  if (claimed.count === 0) return fail(400, { error: TAKEN_ERROR });

  // 2) Комиссияны атомдук түрдө чегерүү (баланс жетиштүү болсо гана)
  const charged = await prisma.driver.updateMany({
    where: { id: driverId, balance: { gte: commission } },
    data: { balance: { decrement: commission }, status: 'BUSY' },
  });
  if (charged.count === 0) {
    // Баланс ушул аралыкта азайып кетти — заказды кайра бошотобуз
    await prisma.order.updateMany({
      where: { id: orderId, driverId, status: 'ASSIGNED' },
      data: { driverId: null, status: 'PENDING', assignedAt: null },
    });
    const now = await prisma.driver.findUnique({ where: { id: driverId }, select: { balance: true } });
    return fail(400, lowBalanceBody(commission, now?.balance ?? 0));
  }

  stopDispatch(orderId);

  const [finalOrder, balanceRow] = await Promise.all([
    prisma.order.findUnique({
      where: { id: orderId },
      include: { driver: { select: SAFE_DRIVER_SELECT } },
    }),
    prisma.driver.findUnique({ where: { id: driverId }, select: { balance: true } }),
  ]);
  const newBalance = balanceRow?.balance ?? 0;

  // Водитель балансты дароо көрөт
  io.to(`driver:${driverId}`).emit('balance:updated', { balance: newBalance });
  const nextMin = getCommissionAmount();
  if (newBalance < nextMin) {
    io.to(`driver:${driverId}`).emit('balance:low', {
      balance: newBalance,
      required: nextMin,
      message: `Балансыңыз аз калды: ${newBalance} сом. Толуктаңыз!`,
    });
  }

  io.emit('order:taken', { orderId, driverId });
  io.emit('order:accepted', finalOrder);
  io.emit('driver:status-changed', { driverId, status: 'BUSY' });
  io.to('admin-room').emit('order:status-changed', { orderId, status: 'ASSIGNED', order: finalOrder });
  io.to('admin-room').emit('notification', {
    title: 'Заказ кабыл алынды',
    message: `#${finalOrder?.orderNumber} — ${finalOrder?.driver?.callsign ? `${finalOrder.driver.callsign} ` : ''}${finalOrder?.driver?.firstName || ''}`,
    type: 'order_accepted',
  });

  return { ok: true, order: finalOrder, balance: newBalance };
}

// ===== DISPATCHER CANCEL =====

/**
 * Диспетчер заказды отмена кылат (мисалы, клиент кайра чалып отмена кылды).
 * Заказ CANCELLED болот, эч кимге жиберилбейт. Водитель алган болсо — ал бошойт,
 * алынган комиссия кайтарылат (водитель күнөөлүү эмес).
 */
export async function dispatcherCancelOrder(orderId: string): Promise<ActionResult> {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) return fail(404, { error: 'Order not found' });

  const cancelled = await prisma.order.updateMany({
    where: { id: orderId, status: { in: ['PENDING', ...ACTIVE_STATUSES] } },
    data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: 'DISPATCHER' },
  });
  if (cancelled.count === 0) return fail(400, { error: 'Заказ мурунтан бүткөн же отмена болгон' });

  // Водительдин экранына "диспетчер отмена кылды" деген кабар
  const notice = {
    orderId,
    orderNumber: order.orderNumber,
    pickupAddress: order.pickupAddress,
    destAddress: order.destAddress,
    by: 'dispatcher',
  };

  // Азыр сунуш көрүп жаткан водительдин экранын жабабыз жана кабарлайбыз
  const offeredTo = activeDispatches.get(orderId)?.currentDriverId;
  if (offeredTo) {
    io.to(`driver:${offeredTo}`).emit('order:expired', { orderId });
    if (offeredTo !== order.driverId) io.to(`driver:${offeredTo}`).emit('order:cancelled-notice', notice);
  }
  stopDispatch(orderId);
  if (order.driverId) io.to(`driver:${order.driverId}`).emit('order:cancelled-notice', notice);

  let refunded = 0;
  if (order.driverId && ACTIVE_STATUSES.includes(order.status)) {
    refunded = order.companyCommission || 0;
    if (refunded > 0) {
      const d = await prisma.driver.update({
        where: { id: order.driverId },
        data: { balance: { increment: refunded } },
        select: { balance: true },
      });
      io.to(`driver:${order.driverId}`).emit('balance:updated', { balance: d.balance });
    }
    await releaseDriver(order.driverId, orderId);
  }

  const updated = await prisma.order.findUnique({ where: { id: orderId } });
  io.emit('order:cancelled', { orderId });
  io.to('admin-room').emit('order:status-changed', { orderId, status: 'CANCELLED', order: updated });
  io.to('admin-room').emit('notification', {
    title: 'Заказ отмена болду',
    message: `#${order.orderNumber} — диспетчер тарабынан отмена кылынды`,
    type: 'order_cancelled',
  });

  return { ok: true, order: updated, balance: refunded };
}

// ===== DRIVER CANCEL =====

/**
 * Водитель кабыл алган заказын отмена кылат.
 * Заказ кайра PENDING болуп, БАШКА водительдерге жиберилет; алынган комиссия водительге кайтарылат.
 * Блоктоо жок.
 */
export async function driverCancelOrder(orderId: string, driverId: string): Promise<ActionResult> {
  if (!orderId || !driverId) return fail(400, { error: 'orderId жана driverId керек' });

  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) return fail(404, { error: 'Order not found' });
  if (order.driverId !== driverId || !ACTIVE_STATUSES.includes(order.status)) {
    return fail(400, { error: 'Бул заказ сизде эмес же мурунтан бүткөн' });
  }

  // Атомдук: заказ ушул водительде болсо гана бошотобуз
  const released = await prisma.order.updateMany({
    where: { id: orderId, driverId, status: { in: ACTIVE_STATUSES } },
    data: {
      status: 'PENDING',
      driverId: null,
      targetDriverId: null,
      assignedAt: null,
      arrivedAt: null,
    },
  });
  if (released.count === 0) return fail(400, { error: 'Бул заказ сизде эмес же мурунтан бүткөн' });

  const refund = order.companyCommission || 0;
  await prisma.driver.update({
    where: { id: driverId },
    data: { balance: { increment: refund } },
  });
  await prisma.driver.updateMany({ where: { id: driverId, status: 'BUSY' }, data: { status: 'ONLINE' } });

  const [fresh, driver] = await Promise.all([
    prisma.order.findUnique({ where: { id: orderId } }),
    prisma.driver.findUnique({ where: { id: driverId }, select: { balance: true, callsign: true, firstName: true } }),
  ]);
  const newBalance = driver?.balance ?? 0;

  io.to(`driver:${driverId}`).emit('balance:updated', { balance: newBalance });
  io.emit('driver:status-changed', { driverId, status: 'ONLINE' });
  io.to('admin-room').emit('order:status-changed', { orderId, status: 'PENDING', order: fresh });
  io.to('admin-room').emit('notification', {
    title: '↩️ Водитель заказды отмена кылды',
    message: `#${order.orderNumber} — ${driver?.callsign ? `${driver.callsign} ` : ''}${driver?.firstName || ''}. Заказ башка водительдерге жиберилди.`,
    type: 'driver_cancelled',
  });

  // Заказ кайра бош водительдерге (отмена кылган водительден башкасына)
  stopDispatch(orderId);
  io.emit('order:available', fresh);
  dispatchOrder(fresh, [driverId]).catch(e => console.error('Re-dispatch after driver cancel error:', e));

  return { ok: true, order: fresh, balance: newBalance };
}

// ===== COMPLETE =====

export async function completeOrder(orderId: string): Promise<ActionResult> {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) return fail(404, { error: 'Order not found' });
  if (order.status === 'COMPLETED') return { ok: true, order: { ...order, waitFee: 0 } };
  if (order.status === 'CANCELLED') return fail(400, { error: 'Заказ отмена болгон' });

  // Күтүү акысы: водитель келгенден (arrivedAt) 2 мүнөттөн ашса +20 сом
  let waitFee = 0;
  const waitStart = order.arrivedAt || order.assignedAt;
  if (waitStart && (Date.now() - new Date(waitStart).getTime()) / 60000 > 2) {
    waitFee = 20;
  }
  const finalPrice = order.price + waitFee;

  const updated = await prisma.order.update({
    where: { id: orderId },
    data: { status: 'COMPLETED', completedAt: new Date(), price: finalPrice },
  });

  if (updated.driverId) {
    // Баланс accept'те чегерилди — бул жерде статус жана статистика гана
    await Promise.all([
      prisma.driver.update({
        where: { id: updated.driverId },
        data: {
          totalOrders: { increment: 1 },
          totalEarnings: { increment: updated.driverEarning || finalPrice },
        },
      }),
      prisma.driver.updateMany({
        where: { id: updated.driverId, status: 'BUSY' },
        data: { status: 'ONLINE' },
      }),
      prisma.payment.upsert({
        where: { orderId: updated.id },
        update: { amount: finalPrice, status: 'completed' },
        create: { orderId: updated.id, amount: finalPrice, method: updated.paymentMethod, status: 'completed' },
      }),
    ]);
    io.to(`driver:${updated.driverId}`).emit('order:completed', updated);
    io.emit('driver:status-changed', { driverId: updated.driverId, status: 'ONLINE' });
  }

  io.to('admin-room').emit('order:completed', updated);
  io.to('admin-room').emit('order:status-changed', { orderId, status: 'COMPLETED', order: updated });

  return { ok: true, order: { ...updated, waitFee } };
}

/** Водительди заказдан бошотот (отмена болгондо). */
export async function releaseDriver(driverId: string, orderId: string) {
  const res = await prisma.driver.updateMany({
    where: { id: driverId, status: 'BUSY' },
    data: { status: 'ONLINE' },
  });
  io.to(`driver:${driverId}`).emit('order:cancelled', { orderId });
  if (res.count > 0) io.emit('driver:status-changed', { driverId, status: 'ONLINE' });
}

/** Позывной боюнча водитель табуу: "001" = "1" = "01". */
export async function findDriverByCallsign(raw: string) {
  const callsign = raw.toString().trim();
  if (!callsign) return null;
  const select = { id: true, firstName: true, lastName: true, callsign: true, status: true, accountStatus: true };
  const exact = await prisma.driver.findFirst({
    where: { callsign, accountStatus: { not: 'ARCHIVED' } },
    select,
  });
  if (exact) return exact;
  const num = parseInt(callsign, 10);
  if (isNaN(num)) return null;
  const all = await prisma.driver.findMany({
    where: { callsign: { not: null }, accountStatus: { not: 'ARCHIVED' } },
    select,
  });
  return all.find(d => parseInt(d.callsign as string, 10) === num) || null;
}
