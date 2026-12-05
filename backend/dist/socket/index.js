"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.forgetDriverLocationInfo = forgetDriverLocationInfo;
exports.setupSocketHandlers = setupSocketHandlers;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const server_1 = require("../server");
const presence_1 = require("../lib/presence");
const orders_1 = require("../lib/orders");
// Safe import — if push module fails, socket still works
let sendPushToAllOnlineDrivers = async () => 0;
try {
    const pushModule = require('../lib/push');
    sendPushToAllOnlineDrivers = pushModule.sendPushToAllOnlineDrivers;
}
catch (e) {
    console.error('Push module failed to load in socket:', e);
}
const LOCATION_DB_EVERY_MS = 10000;
const LOCATION_BROADCAST_MIN_MS = 3000;
const LOCATION_BROADCAST_IDLE_MS = 15000;
// Водительдердин акыркы жайгашкан жери (эс тутумда) — ар бир GPS үчүн базага барбоо үчүн
const locationState = new Map();
function distanceMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
/** Водительдин аты/позывному/телефону өзгөргөндө (мис. админ түзөткөндө) кэшти тазалоо */
function forgetDriverLocationInfo(driverId) {
    const st = locationState.get(driverId);
    if (st)
        st.info = null;
}
function setupSocketHandlers(io) {
    // Track socket → driverId mapping (логдор үчүн)
    const socketToDriver = new Map();
    // Токен болсо — ким экенин аныктайбыз (токенсиз эски колдонмолор да туташа берет)
    io.use((socket, next) => {
        const token = socket.handshake.auth?.token;
        if (token) {
            try {
                socket.data.user = jsonwebtoken_1.default.verify(token, process.env.JWT_SECRET || 'secret');
            }
            catch { }
        }
        next();
    });
    io.on('connection', (socket) => {
        console.log(`🔌 Client connected: ${socket.id}`);
        const user = () => socket.data.user;
        const staff = () => !!user() && user().role !== 'DRIVER' && user().role !== 'CLIENT';
        // Водитель окуялары: токен болсо — өзүнүн id'си гана. Токени жок эски колдонмолор бузулбасын деп уруксат.
        const driverAllowed = (driverId) => {
            if (!driverId)
                return false;
            const u = user();
            if (!u)
                return true;
            return u.role === 'DRIVER' ? u.id === driverId : staff();
        };
        // Driver joins their room
        socket.on('driver:join', (driverId) => {
            if (!driverAllowed(driverId))
                return;
            const room = `driver:${driverId}`;
            const alreadyJoined = socket.rooms.has(room);
            const wasConnected = (0, orders_1.isDriverConnected)(driverId);
            socket.join(room);
            socketToDriver.set(socket.id, driverId);
            if (!alreadyJoined)
                (0, presence_1.setSocketPresence)(socket.id, driverId, true);
            // Жаңы туташуу (чалуудан кийин / колдонмого кайтканда): азыркы сунушту кайра көрсөтөбүз
            if (!alreadyJoined) {
                (0, orders_1.onDriverConnected)(driverId, (event, data) => socket.emit(event, data));
                if (!wasConnected)
                    console.log(`🔄 Driver ${driverId} reconnected`);
            }
        });
        // Колдонмо экранда ачыкпы же фондобу (push жиберүү керекпи — ушуга жараша)
        socket.on('driver:visibility', (data) => {
            if (!driverAllowed(data?.driverId))
                return;
            socket.join(`driver:${data.driverId}`);
            (0, presence_1.setSocketPresence)(socket.id, data.driverId, !!data.visible);
        });
        // Admin/Dispatcher joins
        socket.on('admin:join', (adminId) => {
            // Админ бөлмөсүндө телефондор жана заказдар бар — админ/диспетчер токени менен гана
            if (!staff())
                return;
            socket.join('admin-room');
            console.log(`👨‍💼 Admin ${adminId} joined`);
        });
        // Driver location update — тездик үчүн чектелген:
        //  - башкаларга таратуу: водитель боюнча 3 секундда 1 жолудан көп эмес (жылбаса — 15 сек)
        //  - базага жазуу: водитель боюнча 10 секундда 1 жолу
        //  - статус жиберилбейт (ал driver:status-changed аркылуу келет — эски статус түстү бузбасын)
        socket.on('driver:location', async (data) => {
            try {
                if (!driverAllowed(data?.driverId) || typeof data.lat !== 'number' || typeof data.lng !== 'number')
                    return;
                if (!isFinite(data.lat) || !isFinite(data.lng))
                    return;
                const now = Date.now();
                const prev = locationState.get(data.driverId);
                // Маалыматты эстеп калабыз — кийинки жазууда колдонулат
                const state = prev || { lat: 0, lng: 0, sentAt: 0, dbAt: 0, info: null, infoAt: 0 };
                const moved = prev ? distanceMeters(prev.lat, prev.lng, data.lat, data.lng) : Infinity;
                state.lat = data.lat;
                state.lng = data.lng;
                locationState.set(data.driverId, state);
                // 1) Базага (10 сек сайын)
                if (now - state.dbAt >= LOCATION_DB_EVERY_MS) {
                    state.dbAt = now;
                    server_1.prisma.driver.update({
                        where: { id: data.driverId },
                        data: { latitude: data.lat, longitude: data.lng, lastLocationUpdate: new Date() },
                    }).catch(e => console.error('Location DB error:', e?.message));
                }
                // 2) Таратуу (3 сек сайын, же 15 сек сайын жылбаса)
                const since = now - state.sentAt;
                if (since < LOCATION_BROADCAST_MIN_MS)
                    return;
                if (moved < 10 && since < LOCATION_BROADCAST_IDLE_MS)
                    return;
                state.sentAt = now;
                if (!state.info || now - state.infoAt > 5 * 60 * 1000) {
                    state.info = await server_1.prisma.driver.findUnique({
                        where: { id: data.driverId },
                        select: { firstName: true, lastName: true, callsign: true, phone: true },
                    });
                    state.infoAt = now;
                }
                const info = state.info || {};
                io.emit('driver:location-updated', {
                    driverId: data.driverId,
                    lat: data.lat,
                    lng: data.lng,
                    name: `${info.firstName || ''} ${info.lastName || ''}`.trim(),
                    callsign: info.callsign || '',
                    phone: info.phone || '',
                });
                // Broadcast to all clients watching this driver (via active order)
                io.emit('driver:location-live', { driverId: data.driverId, lat: data.lat, lng: data.lng });
            }
            catch (error) {
                console.error('Location update error:', error);
            }
        });
        // Телефондогу линия статусун серверге шайкештөө (кайра туташканда, экран ачылганда, 30 сек сайын).
        // Телефон — чындык булагы: серверде башкача болуп калса (статус жоголгон / авто-оффлайн) — оңдойбуз.
        // Заказда болсо — BUSY (кызыл) калат. Өзгөрүү жок болсо базага жазылбайт, админге билдирүү жок.
        socket.on('driver:restore-status', async (data) => {
            try {
                if (!driverAllowed(data?.driverId) || !['ONLINE', 'BUSY_PERSONAL'].includes(data.status))
                    return;
                const driver = await server_1.prisma.driver.findUnique({
                    where: { id: data.driverId },
                    select: { status: true, accountStatus: true },
                });
                if (!driver || driver.accountStatus !== 'ACTIVE')
                    return;
                const activeOrder = await server_1.prisma.order.findFirst({
                    where: { driverId: data.driverId, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } },
                    select: { id: true },
                });
                const status = activeOrder ? 'BUSY' : data.status;
                if (driver.status === status)
                    return;
                // Заказы жок "BUSY" — заказ бүткөндө completeOrder өзү ONLINE кылат; бул жерде гана калган учур
                const updated = await server_1.prisma.driver.updateMany({
                    where: { id: data.driverId, status: driver.status },
                    data: { status },
                });
                if (updated.count > 0) {
                    io.emit('driver:status-changed', { driverId: data.driverId, status });
                    console.log(`🔁 Driver ${data.driverId} status synced ${driver.status} → ${status}`);
                }
            }
            catch (error) {
                console.error('Restore status error:', error);
            }
        });
        // Driver status change ("Выйти на линию" / "Занят" / "Завершить линию" баскычтары)
        socket.on('driver:status', async (data) => {
            try {
                if (!driverAllowed(data?.driverId))
                    return;
                const validStatuses = ['ONLINE', 'OFFLINE', 'BUSY', 'BUSY_PERSONAL'];
                let status = validStatuses.includes(data.status) ? data.status : 'OFFLINE';
                // Колунда заказ бар водитель "линияда"/"занят" басса — картада КЫЗЫЛ (заказда) калат
                if (status === 'ONLINE' || status === 'BUSY_PERSONAL') {
                    const activeOrder = await server_1.prisma.order.findFirst({
                        where: { driverId: data.driverId, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } },
                        select: { id: true },
                    });
                    if (activeOrder)
                        status = 'BUSY';
                }
                await Promise.all([
                    server_1.prisma.driver.update({
                        where: { id: data.driverId },
                        data: { status: status },
                    }),
                    server_1.prisma.driverStatusLog.create({
                        data: {
                            driverId: data.driverId,
                            status: status,
                        },
                    }),
                ]);
                // Admin + бардык водительдер картада дароо көрсүн
                io.emit('driver:status-changed', { driverId: data.driverId, status });
                io.to('admin-room').emit('notification', {
                    title: status === 'ONLINE' ? 'Линияга чыкты' :
                        status === 'BUSY_PERSONAL' ? 'По делам' :
                            status === 'OFFLINE' ? 'Линияны бүтүрдү' : 'Статус өзгөрдү',
                    message: `Driver status: ${status}`,
                    type: 'driver_status',
                });
            }
            catch (error) {
                console.error('Status update error:', error);
            }
        });
        // order:new / order:accept / order:complete socket аркылуу кабыл алынбайт —
        // колдонмо HTTP (токен менен текшерилген) колдонот. Бул жол текшерүүсүз заказ кабыл алууга мүмкүндүк берчү.
        // Driver rejects order
        socket.on('order:reject', (data) => {
            if (data?.orderId && data?.driverId && driverAllowed(data.driverId))
                (0, orders_1.rejectOffer)(data.orderId, data.driverId);
            io.to('admin-room').emit('order:rejected', data);
            io.to('admin-room').emit('notification', {
                title: 'Order Rejected',
                message: `A driver rejected order`,
                type: 'order_rejected',
            });
        });
        // Driver arrived at pickup point - notify client
        socket.on('driver:arrived', async (data) => {
            try {
                if (!driverAllowed(data?.driverId))
                    return;
                const order = await server_1.prisma.order.findUnique({ where: { id: data.orderId } });
                const driver = await server_1.prisma.driver.findUnique({
                    where: { id: data.driverId },
                    include: { vehicle: true },
                });
                if (!order || !driver)
                    return;
                // Mark arrived time for 2-min free wait tracking (assignedAt — кабыл алган убакыт сакталат)
                await server_1.prisma.order.update({
                    where: { id: data.orderId },
                    data: { arrivedAt: new Date() },
                });
                // Emit to ALL connected clients (they filter by orderId)
                io.emit('driver:arrived', {
                    orderId: data.orderId,
                    driverName: `${driver.firstName} ${driver.lastName}`,
                    car: driver.vehicle ? `${driver.vehicle.brand} ${driver.vehicle.model}` : '',
                    plate: driver.vehicle?.plateNumber || '',
                    phone: driver.phone,
                    price: order.price,
                });
                io.to('admin-room').emit('notification', {
                    title: 'Driver Arrived',
                    message: `${driver.firstName} arrived at pickup for #${order.orderNumber}`,
                    type: 'driver_arrived',
                });
            }
            catch (error) {
                console.error('Driver arrived error:', error);
            }
        });
        // Client joins order room
        socket.on('join-order', (orderId) => {
            socket.join(`order:${orderId}`);
        });
        // ===== CHAT =====
        // Real-time chat message via socket (alternative to REST)
        socket.on('chat:send', async (data) => {
            try {
                if (!data.text || !data.text.trim())
                    return;
                // Башка бирөөнүн атынан жазууга болбойт
                if (!user() || user().id !== data.senderId)
                    return;
                const message = await server_1.prisma.chatMessage.create({
                    data: {
                        text: data.text.trim(),
                        senderType: data.senderType,
                        senderId: data.senderId,
                        senderName: data.senderName,
                    },
                });
                // Broadcast to everyone
                io.emit('chat:message', message);
            }
            catch (error) {
                console.error('Chat socket error:', error);
            }
        });
        // Join chat room
        socket.on('chat:join', () => {
            socket.join('chat-room');
        });
        // ===== END CHAT =====
        // ===== DIRECT MESSAGES =====
        // User joins their personal DM room
        socket.on('dm:join', (userId) => {
            // Жеке билдирүүлөр — өзүнүн бөлмөсүнө гана
            if (!user() || user().id !== userId)
                return;
            socket.join(`user:${userId}`);
            console.log(`💬 User ${userId} joined DM room`);
        });
        // Send a direct message via socket
        socket.on('dm:send', async (data) => {
            try {
                if (!data.text || !data.text.trim())
                    return;
                if (!data.senderId || !data.receiverId)
                    return;
                if (!user() || user().id !== data.senderId)
                    return;
                const conversationId = [data.senderId, data.receiverId].sort().join('_');
                const message = await server_1.prisma.directMessage.create({
                    data: {
                        text: data.text.trim(),
                        senderId: data.senderId,
                        senderName: data.senderName,
                        senderType: data.senderType,
                        receiverId: data.receiverId,
                        receiverName: data.receiverName,
                        receiverType: data.receiverType,
                        conversationId,
                    },
                });
                // Send to receiver's room
                io.to(`user:${data.receiverId}`).emit('dm:message', message);
                // Send to sender's room (other tabs/devices)
                io.to(`user:${data.senderId}`).emit('dm:message', message);
            }
            catch (error) {
                console.error('DM socket error:', error);
            }
        });
        // Mark DM as read via socket
        socket.on('dm:read', async (data) => {
            try {
                if (!user() || user().id !== data?.userId)
                    return;
                await server_1.prisma.directMessage.updateMany({
                    where: {
                        conversationId: data.conversationId,
                        receiverId: data.userId,
                        isRead: false,
                    },
                    data: { isRead: true },
                });
                // Notify the sender that messages were read
                io.to(`user:${data.userId}`).emit('dm:read-confirmed', { conversationId: data.conversationId });
            }
            catch (error) {
                console.error('DM read socket error:', error);
            }
        });
        // ===== END DIRECT MESSAGES =====
        socket.on('disconnect', () => {
            console.log(`❌ Client disconnected: ${socket.id}`);
            // Водитель линиядан АВТОМАТТЫК ТҮРДӨ ЧЫГАРЫЛБАЙТ.
            // Телефонго чалуу келсе, башка колдонмого өтсө же экран өчсө да — ал линияда калат,
            // картада көрүнөт. Линиядан өзү "Завершить линию" басканда гана чыгат.
            socketToDriver.delete(socket.id);
            (0, presence_1.removeSocketPresence)(socket.id);
        });
    });
}
