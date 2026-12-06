"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.io = exports.prisma = void 0;
const express_1 = __importDefault(require("express"));
const http_1 = require("http");
const socket_io_1 = require("socket.io");
const cors_1 = __importDefault(require("cors"));
const compression_1 = __importDefault(require("compression"));
const helmet_1 = __importDefault(require("helmet"));
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const dotenv_1 = __importDefault(require("dotenv"));
const client_1 = require("@prisma/client");
const auth_routes_1 = __importDefault(require("./routes/auth.routes"));
const driver_routes_1 = __importStar(require("./routes/driver.routes"));
const order_routes_1 = __importDefault(require("./routes/order.routes"));
const client_routes_1 = __importDefault(require("./routes/client.routes"));
const stats_routes_1 = __importDefault(require("./routes/stats.routes"));
const settings_routes_1 = __importDefault(require("./routes/settings.routes"));
const upload_routes_1 = __importDefault(require("./routes/upload.routes"));
const report_routes_1 = __importDefault(require("./routes/report.routes"));
const notification_routes_1 = __importDefault(require("./routes/notification.routes"));
const admin_routes_1 = __importDefault(require("./routes/admin.routes"));
const chat_routes_1 = __importDefault(require("./routes/chat.routes"));
const dm_routes_1 = __importDefault(require("./routes/dm.routes"));
const push_routes_1 = __importDefault(require("./routes/push.routes"));
const socket_1 = require("./socket");
const orders_1 = require("./lib/orders");
const auth_middleware_1 = require("./middleware/auth.middleware");
dotenv_1.default.config();
// BigInt JSON serialization support
BigInt.prototype.toJSON = function () {
    return this.toString();
};
const app = (0, express_1.default)();
const httpServer = (0, http_1.createServer)(app);
exports.prisma = new client_1.PrismaClient();
exports.io = new socket_io_1.Server(httpServer, {
    cors: {
        origin: process.env.CLIENT_URL || 'http://localhost:3000',
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
        credentials: true,
    },
});
// Middleware
app.set('trust proxy', 1);
app.use((0, helmet_1.default)({ contentSecurityPolicy: false }));
app.use((0, cors_1.default)({ origin: true, credentials: true, exposedHeaders: ['x-new-token'] }));
// Жоопторду кысып жиберүү — мобилдик интернетте тезирээк жүктөлөт
app.use((0, compression_1.default)());
const loginLimiter = (0, express_rate_limit_1.default)({
    windowMs: 60 * 1000, max: 5,
    message: { error: 'Слишком много попыток. Подождите 1 минуту.' },
    standardHeaders: true,
});
app.use('/api/auth/admin/login', loginLimiter);
app.use('/api/auth/driver/login', loginLimiter);
// Көп водитель бир мобилдик IP'ден (NAT) чыгат жана GPS тез-тез жиберилет —
// 100/мүн чеги 429 ката берип, баарын жайлатчу. Чекти көтөрдүк, GPS'ти чектен чыгардык.
app.use('/api', (0, express_rate_limit_1.default)({
    windowMs: 60 * 1000,
    max: 2000,
    skip: (req) => req.method === 'PATCH' && /^\/drivers\/[^/]+\/location$/.test(req.path),
}));
// Заказ түзүүнү чектөө — бирөө миңдеген жасалма заказ жибере албасын (диспетчерге жетиштүү)
app.use('/api/orders', (0, express_rate_limit_1.default)({
    windowMs: 60 * 1000,
    max: 40,
    skip: (req) => !(req.method === 'POST' && (req.path === '/' || req.path === '')),
    message: { error: 'Өтө көп заказ. Бир мүнөттөн кийин кайра аракет кылыңыз.' },
}));
app.use(express_1.default.json({ limit: '50mb' }));
app.use(express_1.default.urlencoded({ extended: true, limit: '50mb' }));
// Routes
app.use('/api/auth', auth_routes_1.default);
app.use('/api/drivers', driver_routes_1.default);
app.use('/api/orders', order_routes_1.default);
app.use('/api/clients', client_routes_1.default);
app.use('/api/stats', stats_routes_1.default);
app.use('/api/settings', settings_routes_1.default);
app.use('/api/upload', upload_routes_1.default);
app.use('/api/reports', report_routes_1.default);
app.use('/api/notifications', notification_routes_1.default);
app.use('/api/admins', admin_routes_1.default);
app.use('/api/chat', chat_routes_1.default);
app.use('/api/dm', dm_routes_1.default);
app.use('/api/push', push_routes_1.default);
// ===== INLINE TOPUP ROUTES =====
// POST /api/topup — from bot
app.post('/api/topup', async (req, res) => {
    try {
        const { telegramId, driverName, photoUrl } = req.body;
        if (!telegramId)
            return res.status(400).json({ error: 'telegramId is required' });
        const driver = await exports.prisma.driver.findFirst({
            where: { telegramId: BigInt(telegramId.toString()) },
        });
        if (!driver)
            return res.status(404).json({ error: 'Driver not found with this telegramId' });
        const request = await exports.prisma.topupRequest.create({
            data: {
                driverId: driver.id,
                telegramId: BigInt(telegramId.toString()),
                driverName: driverName || `${driver.firstName} ${driver.lastName}`,
                photoUrl: photoUrl || null,
                status: 'PENDING',
            },
        });
        return res.json({ id: request.id, status: 'PENDING' });
    }
    catch (error) {
        console.error('Topup create error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// GET /api/topup — admin panel
app.get('/api/topup', auth_middleware_1.authenticateToken, async (req, res) => {
    try {
        // Водитель өзүнүн тарыхын гана көрөт; админ — баарын
        const where = req.user?.role === 'DRIVER' ? { driverId: req.user.id } : {};
        if (req.user?.role === 'CLIENT')
            return res.status(403).json({ error: 'Access denied' });
        const requests = await exports.prisma.topupRequest.findMany({
            where,
            include: {
                driver: { select: { id: true, firstName: true, lastName: true, phone: true, balance: true, telegramId: true } },
            },
            orderBy: { createdAt: 'desc' },
        });
        return res.json(requests);
    }
    catch (error) {
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// PATCH /api/topup/:id/approve — admin approves
app.patch('/api/topup/:id/approve', auth_middleware_1.authenticateToken, auth_middleware_1.requireStaff, async (req, res) => {
    try {
        const { id } = req.params;
        const { amount } = req.body;
        if (!amount || amount <= 0)
            return res.status(400).json({ error: 'Valid amount required' });
        const request = await exports.prisma.topupRequest.findUnique({ where: { id: id } });
        if (!request)
            return res.status(404).json({ error: 'Request not found' });
        if (request.status !== 'PENDING')
            return res.status(400).json({ error: 'Already processed' });
        const [, driver] = await Promise.all([
            exports.prisma.topupRequest.update({ where: { id: id }, data: { status: 'APPROVED', amount } }),
            exports.prisma.driver.update({
                where: { id: request.driverId },
                data: { balance: { increment: amount } },
            }),
        ]);
        exports.io.to(`driver:${driver.id}`).emit('balance:updated', { balance: driver.balance });
        return res.json({ success: true, driverName: `${driver.firstName} ${driver.lastName}`, newBalance: driver.balance, amount });
    }
    catch (error) {
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// PATCH /api/topup/:id/reject
app.patch('/api/topup/:id/reject', auth_middleware_1.authenticateToken, auth_middleware_1.requireStaff, async (req, res) => {
    try {
        await exports.prisma.topupRequest.update({ where: { id: req.params.id }, data: { status: 'REJECTED' } });
        return res.json({ success: true });
    }
    catch (error) {
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// ===== END TOPUP ROUTES =====
// ===== INCOMING CALL WEBHOOK (from Tasker) =====
// POST /api/incoming-call — Tasker жиберет чалуу болгондо
app.post('/api/incoming-call', (req, res) => {
    const { phone } = req.body;
    if (!phone)
        return res.status(400).json({ error: 'phone required' });
    const cleaned = phone.toString().trim();
    console.log(`📞 Incoming call from: ${cleaned}`);
    // Socket.IO аркылуу бардык диспетчерлерге жибер
    exports.io.to('admin-room').emit('incoming:call', { phone: cleaned, time: new Date().toISOString() });
    return res.json({ success: true, phone: cleaned });
});
// ===== END INCOMING CALL =====
// ===== CALLSIGN LOGIN (inline to bypass Railway cache) =====
const bcrypt_1 = __importDefault(require("bcrypt"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
app.post('/api/auth/callsign-login', async (req, res) => {
    try {
        const { callsign, password } = req.body;
        if (!callsign || !password)
            return res.status(400).json({ error: 'Позывной жана пароль керек' });
        let driver;
        try {
            driver = await exports.prisma.driver.findFirst({
                where: { callsign: callsign.toString().trim() },
                include: { vehicle: true },
            });
        }
        catch (dbErr) {
            console.error('DB query error in callsign-login:', dbErr.message);
            return res.status(500).json({ error: 'Database error', detail: dbErr.message });
        }
        if (!driver)
            return res.status(404).json({ error: 'Позывной табылган жок. Диспетчерге кайрылыңыз.' });
        if (driver.accountStatus === 'BLOCKED')
            return res.status(403).json({ error: 'Аккаунтуңуз бөгөттөлгөн' });
        if (!driver.password)
            return res.status(400).json({ error: 'Пароль дагы орнотулган эмес' });
        const isValid = await bcrypt_1.default.compare(password, driver.password);
        if (!isValid)
            return res.status(401).json({ error: 'Пароль туура эмес' });
        const token = jsonwebtoken_1.default.sign({ id: driver.id, phone: driver.phone, role: 'DRIVER' }, process.env.JWT_SECRET || 'secret', { expiresIn: '30d' });
        return res.json({
            token,
            driver: {
                id: driver.id, firstName: driver.firstName, lastName: driver.lastName,
                phone: driver.phone, callsign: driver.callsign, status: driver.status,
                accountStatus: driver.accountStatus, vehicle: driver.vehicle,
                rating: driver.rating, totalEarnings: driver.totalEarnings, totalOrders: driver.totalOrders,
            },
        });
    }
    catch (error) {
        console.error('Callsign login error:', error.message, error.stack);
        return res.status(500).json({ error: 'Internal server error', detail: error.message });
    }
});
// ===== SAVE CALLSIGN (inline) =====
app.patch('/api/drivers/:id/callsign', auth_middleware_1.authenticateToken, auth_middleware_1.requireStaff, async (req, res) => {
    try {
        const { callsign } = req.body;
        const { id } = req.params;
        await exports.prisma.driver.update({ where: { id: id }, data: { callsign: callsign || null } });
        (0, socket_1.forgetDriverLocationInfo)(id);
        return res.json({ success: true });
    }
    catch (error) {
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// ===== SAVE PUSH TOKEN =====
app.patch('/api/drivers/:id/push-token', async (req, res) => {
    try {
        const { pushToken } = req.body;
        const { id } = req.params;
        if (!pushToken)
            return res.status(400).json({ error: 'pushToken required' });
        // TODO: Enable after pushToken field added to production DB
        // await prisma.driver.update({ where: { id }, data: { pushToken } });
        console.log(`📱 Push token received for driver ${id} (not saved - field not in DB yet)`);
        return res.json({ success: true });
    }
    catch (error) {
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// ===== END PUSH TOKEN =====
// ===== CLIENT AUTH (email + password) =====
app.post('/api/auth/client/register', async (req, res) => {
    try {
        const { email, password, name, phone } = req.body;
        if (!email || !email.includes('@'))
            return res.status(400).json({ error: 'Email туура эмес' });
        if (!password || password.length < 6)
            return res.status(400).json({ error: 'Пароль минимум 6 символ' });
        if (!name)
            return res.status(400).json({ error: 'Аты-жөнү керек' });
        const clientPhone = phone || `email:${email.toLowerCase().trim()}`;
        const hashedPassword = await bcrypt_1.default.hash(password, 10);
        // Check if client exists - if yes, update their password and let them in
        let client = await exports.prisma.client.findUnique({ where: { phone: clientPhone } });
        if (client) {
            // Update name and set/update password
            client = await exports.prisma.client.update({ where: { phone: clientPhone }, data: { name } });
            // Upsert password in OTP table
            const existingPw = await exports.prisma.oTP.findFirst({ where: { phone: clientPhone, isUsed: false } });
            if (existingPw) {
                await exports.prisma.oTP.update({ where: { id: existingPw.id }, data: { code: hashedPassword } });
            }
            else {
                await exports.prisma.oTP.create({ data: { phone: clientPhone, code: hashedPassword, expiresAt: new Date('2099-01-01'), isUsed: false } });
            }
        }
        else {
            // Create new client
            await exports.prisma.oTP.create({ data: { phone: clientPhone, code: hashedPassword, expiresAt: new Date('2099-01-01'), isUsed: false } });
            client = await exports.prisma.client.create({ data: { name, phone: clientPhone } });
        }
        const token = jsonwebtoken_1.default.sign({ id: client.id, phone: client.phone, role: 'CLIENT' }, process.env.JWT_SECRET || 'secret', { expiresIn: '30d' });
        return res.json({ token, client: { id: client.id, name: client.name, phone: clientPhone, email } });
    }
    catch (error) {
        console.error('Client register error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
});
app.post('/api/auth/client/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password)
            return res.status(400).json({ error: 'Email жана пароль керек' });
        const clientPhone = `email:${email.toLowerCase().trim()}`;
        const client = await exports.prisma.client.findUnique({ where: { phone: clientPhone } });
        if (!client)
            return res.status(404).json({ error: 'Аккаунт табылган жок. Катталыңыз.' });
        // Find password hash from OTP table
        const otpRecord = await exports.prisma.oTP.findFirst({
            where: { phone: clientPhone, isUsed: false },
            orderBy: { createdAt: 'desc' },
        });
        if (!otpRecord)
            return res.status(401).json({ error: 'Пароль туура эмес' });
        const isValid = await bcrypt_1.default.compare(password, otpRecord.code);
        if (!isValid)
            return res.status(401).json({ error: 'Пароль туура эмес' });
        const token = jsonwebtoken_1.default.sign({ id: client.id, phone: client.phone, role: 'CLIENT' }, process.env.JWT_SECRET || 'secret', { expiresIn: '30d' });
        return res.json({ token, client: { id: client.id, name: client.name, phone: clientPhone, email } });
    }
    catch (error) {
        console.error('Client login error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// ===== CLIENT AUTH (email + OTP password) =====
app.post('/api/auth/client/request-otp', async (req, res) => {
    try {
        const { email } = req.body;
        if (!email || !email.includes('@'))
            return res.status(400).json({ error: 'Email туура эмес' });
        const code = Math.floor(100000 + Math.random() * 900000).toString();
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
        const phone = `email:${email.toLowerCase().trim()}`;
        await exports.prisma.oTP.create({ data: { phone, code, expiresAt } });
        console.log(`📧 Client OTP for ${email}: ${code}`);
        // Send email via Resend (lazy init)
        const resendKey = process.env.RESEND_API_KEY;
        if (resendKey) {
            try {
                const { Resend } = await Promise.resolve().then(() => __importStar(require('resend')));
                const resendClient = new Resend(resendKey);
                await resendClient.emails.send({
                    from: 'EKIDOS TAXI <onboarding@resend.dev>',
                    to: email,
                    subject: 'EKIDOS TAXI — Кирүү коду',
                    html: `<div style="font-family:Arial,sans-serif;max-width:400px;margin:0 auto;padding:24px"><h1 style="color:#ef4444;font-size:28px;font-weight:900;margin:0">EKIDOS<span style="color:#111"> TAXI</span></h1><p style="color:#666;font-size:14px;margin-top:4px">Токтогул</p><hr style="border:none;border-top:1px solid #eee;margin:20px 0"/><p style="color:#333;font-size:16px">Кирүү үчүн кодуңуз:</p><div style="background:#f5f5f5;border-radius:12px;padding:20px;text-align:center;margin:16px 0"><span style="font-size:36px;font-weight:900;letter-spacing:8px;color:#ef4444">${code}</span></div><p style="color:#999;font-size:12px">Код 10 мүнөттүн ичинде жараксыз болот.</p></div>`,
                });
            }
            catch (emailErr) {
                console.error('Email send error:', emailErr);
            }
        }
        return res.json({ message: 'Код жөнөтүлдү', email });
    }
    catch (error) {
        console.error('Client OTP error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
});
app.post('/api/auth/client/verify-otp', async (req, res) => {
    try {
        const { email, code } = req.body;
        if (!email || !code)
            return res.status(400).json({ error: 'Email жана код керек' });
        const phone = `email:${email.toLowerCase().trim()}`;
        const otp = await exports.prisma.oTP.findFirst({
            where: { phone, code, isUsed: false, expiresAt: { gte: new Date() } },
            orderBy: { createdAt: 'desc' },
        });
        if (!otp)
            return res.status(401).json({ error: 'Код туура эмес же мөөнөтү өттү' });
        await exports.prisma.oTP.update({ where: { id: otp.id }, data: { isUsed: true } });
        let client = await exports.prisma.client.findUnique({ where: { phone } });
        if (!client)
            client = await exports.prisma.client.create({ data: { name: email, phone } });
        const token = (await Promise.resolve().then(() => __importStar(require('jsonwebtoken')))).default.sign({ id: client.id, phone: client.phone, role: 'CLIENT' }, process.env.JWT_SECRET || 'secret', { expiresIn: '30d' });
        return res.json({ token, client: { id: client.id, phone: client.phone, name: client.name, email } });
    }
    catch (error) {
        console.error('Client verify error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// ===== END CLIENT AUTH =====
// ===== RATING =====
app.post('/api/orders/:id/rate', async (req, res) => {
    try {
        const { id } = req.params;
        const { rating, comment } = req.body;
        if (!rating || rating < 1 || rating > 5) {
            return res.status(400).json({ error: 'Rating must be 1-5' });
        }
        const order = await exports.prisma.order.findUnique({ where: { id: id } });
        if (!order)
            return res.status(404).json({ error: 'Order not found' });
        if (!order.driverId)
            return res.status(400).json({ error: 'No driver assigned' });
        // Save rating to order comment field (rating field not in DB yet)
        await exports.prisma.order.update({
            where: { id: id },
            data: { comment: `rating:${rating}${comment ? ' ' + comment : ''}` },
        });
        return res.json({ success: true });
    }
    catch (error) {
        console.error('Rating error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// ===== END RATING =====
// ===== TARIFF MANAGEMENT =====
app.get('/api/tariffs', (req, res) => {
    const { TARIFFS, COMPANY_COMMISSION } = require('./lib/tariff');
    return res.json({ tariffs: TARIFFS, commission: COMPANY_COMMISSION });
});
app.put('/api/tariffs', async (req, res) => {
    // TODO: Enable after tariffs field added to settings table
    return res.json({ success: true, message: 'Tariff update not yet available' });
});
// ===== END TARIFF MANAGEMENT =====
app.get('/api/health', async (_, res) => {
    try {
        // Test database connection
        const driverCount = await exports.prisma.driver.count();
        const orderCount = await exports.prisma.order.count();
        res.json({
            status: 'ok',
            timestamp: new Date().toISOString(),
            db: { drivers: driverCount, orders: orderCount },
        });
    }
    catch (dbError) {
        res.json({
            status: 'db_error',
            timestamp: new Date().toISOString(),
            error: dbError.message,
        });
    }
});
// Socket.IO
(0, socket_1.setupSocketHandlers)(exports.io);
const PORT = parseInt(process.env.PORT || '5000', 10);
// ===== PENDING ORDER REASSIGNMENT ENGINE =====
// Every 5 seconds: PENDING заказдарды бош водительдерге кайра сунуштайт (lib/orders.ts).
// Позывной менен берилген заказ ошол водительге гана кетет.
setInterval(orders_1.dispatchPendingOrders, 5000);
// ===== END PENDING ORDER REASSIGNMENT ENGINE =====
// ===== AUTO CLEANUP: stuck orders + blocked drivers =====
async function autoCleanup() {
    try {
        // 1. Complete any ASSIGNED orders older than 30 minutes (stuck)
        const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000);
        const stuckOrders = await exports.prisma.order.findMany({
            where: {
                status: { in: ['ASSIGNED', 'IN_PROGRESS'] },
                updatedAt: { lt: thirtyMinutesAgo },
            },
            select: { id: true, orderNumber: true, driverId: true },
        });
        for (const order of stuckOrders) {
            const updated = await exports.prisma.order.update({
                where: { id: order.id },
                data: { status: 'COMPLETED', completedAt: new Date() },
            });
            // Комиссия accept'те алынган — бул жерде кайра АЛЫНБАЙТ (мурун эки жолу алынып калчу)
            if (order.driverId) {
                await Promise.all([
                    exports.prisma.driver.update({
                        where: { id: order.driverId },
                        data: { totalOrders: { increment: 1 } },
                    }),
                    exports.prisma.driver.updateMany({
                        where: { id: order.driverId, status: 'BUSY' },
                        data: { status: 'ONLINE' },
                    }),
                ]);
                exports.io.to(`driver:${order.driverId}`).emit('order:completed', updated);
                exports.io.emit('driver:status-changed', { driverId: order.driverId, status: 'ONLINE' });
            }
            exports.io.to('admin-room').emit('order:completed', updated);
            console.log(`🧹 Auto-completed stuck order #${order.orderNumber}`);
        }
        // 2. Unblock any drivers whose blockedUntil has passed
        const now = new Date();
        const expiredBlocks = await exports.prisma.driver.findMany({
            where: {
                accountStatus: 'BLOCKED',
                blockedUntil: { lt: now },
            },
            select: { id: true, firstName: true, lastName: true },
        });
        for (const driver of expiredBlocks) {
            await exports.prisma.driver.update({
                where: { id: driver.id },
                data: { accountStatus: 'ACTIVE', blockedUntil: null },
            });
            console.log(`🔓 Auto-unblocked driver ${driver.firstName} ${driver.lastName}`);
        }
    }
    catch (e) {
        console.error('autoCleanup error:', e);
    }
}
// Run every 2 minutes
setInterval(autoCleanup, 2 * 60 * 1000);
autoCleanup(); // Run immediately on startup
// ===== END AUTO CLEANUP =====
// ===== AUTO MIGRATION: add options column if missing =====
async function ensureOptionsColumn() {
    try {
        await exports.prisma.$executeRawUnsafe(`
      ALTER TABLE orders ADD COLUMN IF NOT EXISTS options TEXT[] DEFAULT '{}';
    `);
        await exports.prisma.$executeRawUnsafe(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS "targetDriverId" TEXT;`);
        await exports.prisma.$executeRawUnsafe(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS "arrivedAt" TIMESTAMP(3);`);
        await exports.prisma.$executeRawUnsafe(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS "cancelledBy" TEXT;`);
        // Web Push таблицалары (prisma db push иштебей калса да болсун)
        await exports.prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "push_subscriptions" (
      "id" TEXT PRIMARY KEY, "driverId" TEXT NOT NULL, "endpoint" TEXT NOT NULL UNIQUE,
      "p256dh" TEXT NOT NULL, "auth" TEXT NOT NULL, "lang" TEXT NOT NULL DEFAULT 'ru',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
        await exports.prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "push_subscriptions_driverId_idx" ON "push_subscriptions" ("driverId");`);
        await exports.prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "app_secrets" (
      "key" TEXT PRIMARY KEY, "value" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
        // Заказ көбөйгөндө да тез иштеши үчүн индекстер
        await exports.prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "orders_status_idx" ON orders ("status");`);
        await exports.prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "orders_driverId_status_idx" ON orders ("driverId", "status");`);
        await exports.prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "orders_createdAt_idx" ON orders ("createdAt");`);
        console.log('✅ options column ensured');
    }
    catch (e) {
        console.error('Migration options column error:', e);
    }
}
ensureOptionsColumn().then(setAllDriversPassword);
// ===== Бардык водительдерге бирдей пароль (234756) — бир жолу гана аткарылат =====
async function setAllDriversPassword() {
    const MARK = 'migr_driver_password_234756';
    try {
        const done = await exports.prisma.appSecret.findUnique({ where: { key: MARK } });
        if (done)
            return;
        const hash = await bcrypt_1.default.hash(driver_routes_1.DRIVER_PASSWORD, 10);
        const res = await exports.prisma.driver.updateMany({ data: { password: hash, displayPassword: driver_routes_1.DRIVER_PASSWORD } });
        await exports.prisma.appSecret.create({ data: { key: MARK, value: new Date().toISOString() } });
        console.log(`🔑 Бардык водительдерге (${res.count}) бирдей пароль коюлду`);
    }
    catch (e) {
        console.error('Driver password migration error:', e?.message);
    }
}
// ===== END AUTO MIGRATION =====
// @ts-ignore
httpServer.listen(PORT, '0.0.0.0', async () => {
    console.log(`🚀 EKIDOS TAXI Server running on 0.0.0.0:${PORT}`);
    console.log(`📡 Socket.IO ready`);
    if (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'secret' || process.env.JWT_SECRET.length < 16) {
        console.error('⚠️  JWT_SECRET коюлган эмес же өтө кыска! Railway Variables\'ке узун кокус JWT_SECRET кошуңуз — антпесе каалаган адам өзүн админ кылып көрсөтө алат.');
    }
    // Кайсы базага туташканын жана таблицалар бар экенин текшерүү (пароль жазылбайт)
    try {
        const describe = (raw) => {
            if (!raw)
                return '(жок)';
            try {
                const u = new URL(raw);
                return `${u.username || '?'}@${u.hostname}:${u.port || '5432'}/${u.pathname.replace('/', '') || '?'}`;
            }
            catch {
                return '(окулбады)';
            }
        };
        console.log(`🗄  DATABASE_URL → ${describe(process.env.DATABASE_URL)}`);
        console.log(`🗄  DIRECT_URL   → ${describe(process.env.DIRECT_URL)}`);
        const rows = await exports.prisma.$queryRawUnsafe(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('orders', 'drivers', 'admins')`);
        const found = rows.map(r => r.table_name).sort();
        if (found.length < 3) {
            console.error(`❌ БАЗАДА ТАБЛИЦАЛАР ЖОК (табылганы: ${found.join(', ') || 'эч нерсе'}). ` +
                `DATABASE_URL маалыматтар турган базаны көрсөтпөй жатат — Railway Variables'тен DATABASE_URL жана DIRECT_URL бир эле базабы, текшериңиз.`);
        }
        else {
            const [drivers, orders] = await Promise.all([exports.prisma.driver.count(), exports.prisma.order.count()]);
            console.log(`✅ База туура: ${drivers} водитель, ${orders} заказ`);
        }
    }
    catch (e) {
        console.error('❌ Базаны текшерүү катасы:', e?.message);
    }
    // One-time fix: reset Исхак's corrupted balance to 1000
    try {
        const iskhak = await exports.prisma.driver.findUnique({
            where: { id: 'ad82e29e-f397-4f11-a4ee-8c3233627037' },
            select: { balance: true, firstName: true },
        });
        if (iskhak && iskhak.balance > 1000000) {
            await exports.prisma.driver.update({
                where: { id: 'ad82e29e-f397-4f11-a4ee-8c3233627037' },
                data: { balance: 1000 },
            });
            console.log('✅ Fixed Исхак balance: 1000');
        }
    }
    catch (e) { /* ignore */ }
});
// Кокус ката бүт серверди өчүрбөсүн (бир суроо-талаптагы ката башкаларына тийбейт) — логго гана жазабыз
process.on('unhandledRejection', (reason) => {
    console.error('⚠️ Unhandled rejection (server continues):', reason?.message || reason);
});
process.on('uncaughtException', (err) => {
    console.error('⚠️ Uncaught exception (server continues):', err?.message || err);
});
process.on('SIGINT', async () => { await exports.prisma.$disconnect(); process.exit(0); });
process.on('SIGTERM', async () => { await exports.prisma.$disconnect(); process.exit(0); });
