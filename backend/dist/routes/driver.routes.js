"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const bcrypt_1 = __importDefault(require("bcrypt"));
const server_1 = require("../server");
const server_2 = require("../server");
const auth_middleware_1 = require("../middleware/auth.middleware");
const tariff_1 = require("../lib/tariff");
const socket_1 = require("../socket");
const router = (0, express_1.Router)();
const isStaffUser = (req) => !!req.user && req.user.role !== 'DRIVER' && req.user.role !== 'CLIENT';
/** Generate random 8-char password: digits + uppercase */
function generatePassword() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let pw = '';
    for (let i = 0; i < 8; i++) {
        pw += chars[Math.floor(Math.random() * chars.length)];
    }
    return pw;
}
// Get all drivers
router.get('/', auth_middleware_1.authenticateToken, async (req, res) => {
    try {
        // Водительге (чат үчүн) — паролсуз, телефонсуз, балансыз кыска тизме гана
        if (req.user?.role === 'DRIVER' || req.user?.role === 'CLIENT') {
            const list = await server_1.prisma.driver.findMany({
                where: { accountStatus: { not: 'ARCHIVED' } },
                select: { id: true, firstName: true, lastName: true, callsign: true, status: true },
                orderBy: { createdAt: 'desc' },
                take: 500,
            });
            return res.json({ drivers: list, total: list.length, page: 1, limit: list.length });
        }
        const { status, accountStatus, search, page = '1', limit = '50' } = req.query;
        const where = {};
        if (status)
            where.status = status;
        if (accountStatus) {
            where.accountStatus = accountStatus;
        }
        else {
            // By default, exclude archived drivers from main list
            where.accountStatus = { not: 'ARCHIVED' };
        }
        if (search) {
            where.OR = [
                { firstName: { contains: search, mode: 'insensitive' } },
                { lastName: { contains: search, mode: 'insensitive' } },
                { phone: { contains: search } },
            ];
        }
        const skip = (parseInt(page) - 1) * parseInt(limit);
        const [drivers, total] = await Promise.all([
            server_1.prisma.driver.findMany({
                where,
                include: { vehicle: true },
                orderBy: { createdAt: 'desc' },
                skip,
                take: parseInt(limit),
            }),
            server_1.prisma.driver.count({ where }),
        ]);
        // Serialize BigInt (telegramId) to string
        const serialize = (obj) => JSON.parse(JSON.stringify(obj, (_, v) => typeof v === 'bigint' ? v.toString() : v));
        return res.json({ drivers: serialize(drivers), total, page: parseInt(page), limit: parseInt(limit) });
    }
    catch (error) {
        console.error('Get drivers error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// Search drivers by callsign (for admin balance topup)
router.get('/search/callsign', auth_middleware_1.authenticateToken, auth_middleware_1.requireStaff, async (req, res) => {
    try {
        const { q } = req.query;
        if (!q || q.trim().length === 0) {
            return res.json([]);
        }
        const drivers = await server_1.prisma.driver.findMany({
            where: {
                OR: [
                    { callsign: { contains: q, mode: 'insensitive' } },
                    { firstName: { contains: q, mode: 'insensitive' } },
                    { lastName: { contains: q, mode: 'insensitive' } },
                ],
            },
            select: {
                id: true,
                firstName: true,
                lastName: true,
                callsign: true,
                phone: true,
                balance: true,
            },
            take: 10,
        });
        return res.json(drivers);
    }
    catch (error) {
        console.error('Search drivers error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// Get all online/busy drivers with status info (for driver map — see other drivers)
router.get('/online-with-status', auth_middleware_1.authenticateToken, async (req, res) => {
    try {
        const drivers = await server_1.prisma.driver.findMany({
            where: {
                status: { in: ['ONLINE', 'BUSY', 'BUSY_PERSONAL'] },
                accountStatus: 'ACTIVE',
                latitude: { not: null },
                longitude: { not: null },
            },
            select: {
                id: true,
                firstName: true,
                lastName: true,
                callsign: true,
                phone: true,
                status: true,
                latitude: true,
                longitude: true,
            },
        });
        return res.json(drivers.map(d => ({
            id: d.id,
            lat: d.latitude,
            lng: d.longitude,
            status: d.status,
            name: `${d.firstName} ${d.lastName}`,
            callsign: d.callsign || '',
            phone: d.phone || '',
        })));
    }
    catch (error) {
        return res.json([]);
    }
});
// Get single driver (public - for client to see accepted driver info)
router.get('/:id/public', async (req, res) => {
    try {
        const id = req.params.id;
        const driver = await server_1.prisma.driver.findUnique({
            where: { id },
            select: { firstName: true, lastName: true, phone: true, latitude: true, longitude: true, vehicle: true, callsign: true },
        });
        if (!driver)
            return res.status(404).json({ error: 'Driver not found' });
        return res.json(driver);
    }
    catch (error) {
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// Get single driver
router.get('/:id', auth_middleware_1.authenticateToken, async (req, res) => {
    try {
        const id = req.params.id;
        // Водитель өзүнүн маалыматын гана көрөт
        if (!isStaffUser(req) && req.user?.id !== id)
            return res.status(403).json({ error: 'Access denied' });
        const driver = await server_1.prisma.driver.findUnique({
            where: { id },
            include: { vehicle: true, documents: true, orders: { take: 20, orderBy: { createdAt: 'desc' } } },
        });
        if (!driver)
            return res.status(404).json({ error: 'Driver not found' });
        const { password, ...safe } = driver;
        if (!isStaffUser(req))
            delete safe.displayPassword;
        return res.json(JSON.parse(JSON.stringify(safe, (_, v) => typeof v === 'bigint' ? v.toString() : v)));
    }
    catch (error) {
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// Create driver — auto-generates password, saves hashed + plain
router.post('/', auth_middleware_1.authenticateToken, (0, auth_middleware_1.authorizeRoles)('ADMIN', 'DISPATCHER'), async (req, res) => {
    try {
        const { firstName, lastName, middleName, birthDate, phone, whatsappNumber, passportNumber, passportPhoto, licenseNumber, licensePhoto, techPassportNumber, techPassportPhoto, driverPhoto, notes, accountStatus, vehicleBrand, vehicleModel, vehicleYear, vehicleColor, plateNumber, insuranceNumber, telegramId, callsign, } = req.body;
        if (!phone)
            return res.status(400).json({ error: 'Phone number is required' });
        // Generate unique password for this driver (hash параллель эсептелет)
        const plainPassword = generatePassword();
        const [existing, callsignTaken, hashedPassword] = await Promise.all([
            server_1.prisma.driver.findUnique({ where: { phone }, select: { id: true } }),
            callsign ? server_1.prisma.driver.findUnique({ where: { callsign }, select: { id: true } }) : Promise.resolve(null),
            bcrypt_1.default.hash(plainPassword, 10),
        ]);
        if (existing) {
            return res.status(400).json({ error: 'Водитель с таким номером уже существует' });
        }
        if (callsignTaken) {
            return res.status(400).json({ error: `Позывной ${callsign} уже занят` });
        }
        const driver = await server_1.prisma.driver.create({
            data: {
                firstName,
                lastName,
                middleName,
                birthDate: birthDate ? new Date(birthDate) : null,
                phone,
                password: hashedPassword,
                displayPassword: plainPassword, // Only visible to admin, not to driver
                whatsappNumber,
                telegramId: telegramId && telegramId.toString().trim() ? BigInt(telegramId.toString().trim()) : null,
                passportNumber,
                passportPhoto,
                licenseNumber,
                licensePhoto,
                techPassportNumber,
                techPassportPhoto,
                driverPhoto,
                notes,
                accountStatus: accountStatus || 'PENDING',
                callsign: callsign || undefined,
                vehicle: vehicleBrand ? {
                    create: {
                        brand: vehicleBrand,
                        model: vehicleModel,
                        year: parseInt(vehicleYear) || new Date().getFullYear(),
                        color: vehicleColor || '',
                        plateNumber: plateNumber || '',
                        insuranceNumber,
                    },
                } : undefined,
            },
            include: { vehicle: true },
        });
        // Notify admins of new driver registration
        server_2.io.to('admin-room').emit('notification', {
            title: 'Новый водитель',
            message: `Зарегистрирован ${firstName} ${lastName} — пароль: ${plainPassword}`,
            type: 'new_driver',
        });
        server_2.io.to('admin-room').emit('driver:created', { id: driver.id });
        return res.status(201).json(JSON.parse(JSON.stringify({ ...driver, plainPassword }, (_, v) => typeof v === 'bigint' ? v.toString() : v)));
    }
    catch (error) {
        console.error('Create driver error:', error);
        if (error?.code === 'P2002') {
            const field = (error.meta?.target || []).join(', ');
            return res.status(400).json({ error: `Бул маалымат мурунтан бар (${field}): телефон, позывной же мамлекеттик номер кайталанды` });
        }
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// Update driver
router.put('/:id', auth_middleware_1.authenticateToken, auth_middleware_1.requireStaff, async (req, res) => {
    try {
        const id = req.params.id;
        const { firstName, lastName, middleName, birthDate, phone, whatsappNumber, passportNumber, passportPhoto, licenseNumber, licensePhoto, techPassportNumber, techPassportPhoto, driverPhoto, notes, accountStatus, vehicleBrand, vehicleModel, vehicleYear, vehicleColor, plateNumber, insuranceNumber, telegramId, callsign, blockedUntil, balance, } = req.body;
        const updateData = {
            firstName,
            lastName,
            middleName,
            birthDate: birthDate ? new Date(birthDate) : undefined,
            phone,
            whatsappNumber,
            telegramId: telegramId && telegramId.toString().trim() ? BigInt(telegramId.toString().trim()) : undefined,
            passportNumber,
            passportPhoto,
            licenseNumber,
            licensePhoto,
            techPassportNumber,
            techPassportPhoto,
            driverPhoto,
            notes,
            accountStatus,
            callsign: callsign || undefined,
            blockedUntil: blockedUntil === null ? null : (blockedUntil ? new Date(blockedUntil) : undefined),
            ...(balance !== undefined ? { balance: Number(balance) } : {}),
        };
        const driver = await server_1.prisma.driver.update({
            where: { id },
            data: updateData,
            include: { vehicle: true },
        });
        if (vehicleBrand && driver.vehicle) {
            await server_1.prisma.vehicle.update({
                where: { id: driver.vehicle.id },
                data: {
                    brand: vehicleBrand,
                    model: vehicleModel,
                    year: parseInt(vehicleYear) || driver.vehicle.year,
                    color: vehicleColor || driver.vehicle.color,
                    plateNumber: plateNumber || driver.vehicle.plateNumber,
                    insuranceNumber,
                },
            });
        }
        else if (vehicleBrand && !driver.vehicle) {
            await server_1.prisma.vehicle.create({
                data: {
                    brand: vehicleBrand,
                    model: vehicleModel,
                    year: parseInt(vehicleYear) || new Date().getFullYear(),
                    color: vehicleColor || '',
                    plateNumber: plateNumber || '',
                    insuranceNumber,
                    driverId: driver.id,
                },
            });
        }
        if (balance !== undefined) {
            server_2.io.to(`driver:${id}`).emit('balance:updated', { balance: driver.balance });
        }
        (0, socket_1.forgetDriverLocationInfo)(id);
        const updated = await server_1.prisma.driver.findUnique({ where: { id }, include: { vehicle: true } });
        return res.json(JSON.parse(JSON.stringify(updated, (_, v) => typeof v === 'bigint' ? v.toString() : v)));
    }
    catch (error) {
        console.error('Update driver error:', error);
        if (error?.code === 'P2002') {
            return res.status(400).json({ error: 'Телефон, позывной же мамлекеттик номер башка водительде бар' });
        }
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// Delete driver (soft delete — archive, not permanent)
router.delete('/:id', auth_middleware_1.authenticateToken, (0, auth_middleware_1.authorizeRoles)('ADMIN'), async (req, res) => {
    try {
        const id = req.params.id;
        await server_1.prisma.driver.update({
            where: { id },
            data: {
                accountStatus: 'ARCHIVED',
                status: 'OFFLINE',
            },
        });
        return res.json({ message: 'Driver archived successfully' });
    }
    catch (error) {
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// Get archived (deleted) drivers
router.get('/archived/list', auth_middleware_1.authenticateToken, (0, auth_middleware_1.authorizeRoles)('ADMIN'), async (req, res) => {
    try {
        const drivers = await server_1.prisma.driver.findMany({
            where: { accountStatus: 'ARCHIVED' },
            include: { vehicle: true },
            orderBy: { updatedAt: 'desc' },
        });
        const serialize = (obj) => JSON.parse(JSON.stringify(obj, (_, v) => typeof v === 'bigint' ? v.toString() : v));
        return res.json({ drivers: serialize(drivers), total: drivers.length });
    }
    catch (error) {
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// Restore archived driver
router.patch('/:id/restore', auth_middleware_1.authenticateToken, (0, auth_middleware_1.authorizeRoles)('ADMIN'), async (req, res) => {
    try {
        const id = req.params.id;
        await server_1.prisma.driver.update({
            where: { id },
            data: { accountStatus: 'ACTIVE', status: 'OFFLINE' },
        });
        return res.json({ message: 'Driver restored successfully' });
    }
    catch (error) {
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// Permanently delete archived driver (only for ARCHIVED drivers)
router.delete('/:id/permanent', auth_middleware_1.authenticateToken, (0, auth_middleware_1.authorizeRoles)('ADMIN'), async (req, res) => {
    try {
        const id = req.params.id;
        const driver = await server_1.prisma.driver.findUnique({ where: { id } });
        if (!driver)
            return res.status(404).json({ error: 'Driver not found' });
        if (driver.accountStatus !== 'ARCHIVED') {
            return res.status(400).json({ error: 'Алгач архивдеп, анан гана толук өчүрүңүз' });
        }
        await server_1.prisma.driver.delete({ where: { id } });
        return res.json({ message: 'Driver permanently deleted' });
    }
    catch (error) {
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// Update driver location (from driver app GPS)
router.patch('/:id/location', auth_middleware_1.authenticateToken, async (req, res) => {
    try {
        const id = req.params.id;
        if (req.user?.role === 'DRIVER' && req.user.id !== id)
            return res.status(403).json({ error: 'Access denied' });
        const { latitude, longitude } = req.body;
        if (latitude == null || longitude == null) {
            return res.status(400).json({ error: 'latitude and longitude required' });
        }
        await server_1.prisma.driver.update({
            where: { id },
            data: { latitude, longitude, lastLocationUpdate: new Date() },
        });
        return res.json({ ok: true });
    }
    catch (error) {
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// Update driver status
router.patch('/:id/status', auth_middleware_1.authenticateToken, async (req, res) => {
    try {
        const id = req.params.id;
        if (!isStaffUser(req) && req.user?.id !== id)
            return res.status(403).json({ error: 'Access denied' });
        const { status } = req.body;
        const driver = await server_1.prisma.driver.update({ where: { id }, data: { status } });
        return res.json(driver);
    }
    catch (error) {
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// Reset driver password — generates new random password
router.patch('/:id/reset-password', auth_middleware_1.authenticateToken, (0, auth_middleware_1.authorizeRoles)('ADMIN', 'DISPATCHER'), async (req, res) => {
    try {
        const id = req.params.id;
        const newPassword = generatePassword();
        const hashedPassword = await bcrypt_1.default.hash(newPassword, 10);
        await server_1.prisma.driver.update({
            where: { id },
            data: {
                password: hashedPassword,
                displayPassword: newPassword,
            },
        });
        return res.json({ password: newPassword, message: 'Пароль успешно сброшен' });
    }
    catch (error) {
        console.error('Reset password error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// Direct balance topup by admin (no topup request needed)
router.patch('/:id/balance', auth_middleware_1.authenticateToken, async (req, res) => {
    if (!req.user || req.user.role === 'DRIVER') {
        return res.status(403).json({ error: 'Access denied. Insufficient permissions.' });
    }
    try {
        const id = req.params.id;
        const { amount, setBalance } = req.body;
        let driver;
        // setBalance — absolute value set (admin reset)
        if (setBalance !== undefined) {
            driver = await server_1.prisma.driver.update({
                where: { id },
                data: { balance: Number(setBalance) },
            });
        }
        else {
            if (!amount || amount <= 0) {
                return res.status(400).json({ error: 'Valid amount is required' });
            }
            driver = await server_1.prisma.driver.update({
                where: { id },
                data: { balance: { increment: amount } },
            });
        }
        // Notify driver in realtime via socket
        server_2.io.to(`driver:${id}`).emit('balance:updated', { balance: driver.balance });
        // Save topup to TopupRequest history (фондо — жоопту кармабайт)
        server_1.prisma.topupRequest.create({
            data: {
                driverId: id,
                amount: amount || setBalance || 0,
                status: 'APPROVED',
                note: `Админ тарабынан кошулду`,
            },
        }).catch(() => { });
        return res.json({
            success: true,
            driverName: `${driver.firstName} ${driver.lastName}`,
            callsign: driver.callsign,
            newBalance: driver.balance,
            amount: amount || setBalance,
        });
    }
    catch (error) {
        console.error('Direct balance topup error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// Admin: driver's balance — WITHDRAW (баланстан алуу). Баланс жетишсиз болсо алынбайт.
router.patch('/:id/balance-withdraw', auth_middleware_1.authenticateToken, async (req, res) => {
    if (!req.user || req.user.role === 'DRIVER') {
        return res.status(403).json({ error: 'Access denied. Insufficient permissions.' });
    }
    try {
        const id = req.params.id;
        const amount = Number(req.body.amount);
        if (!amount || !isFinite(amount) || amount <= 0) {
            return res.status(400).json({ error: 'Сумманы туура жазыңыз' });
        }
        // Атомдук: баланс жетиштүү болсо гана кемитет
        const result = await server_1.prisma.driver.updateMany({
            where: { id, balance: { gte: amount } },
            data: { balance: { decrement: amount } },
        });
        const driver = await server_1.prisma.driver.findUnique({
            where: { id },
            select: { id: true, firstName: true, lastName: true, callsign: true, balance: true },
        });
        if (!driver)
            return res.status(404).json({ error: 'Driver not found' });
        if (result.count === 0) {
            return res.status(400).json({
                error: `Балансы жетишсиз: ${driver.balance} сом. ${amount} сом алуу мүмкүн эмес`,
                current: driver.balance,
            });
        }
        // Водитель балансты дароо көрөт
        server_2.io.to(`driver:${id}`).emit('balance:updated', { balance: driver.balance });
        const minBalance = (0, tariff_1.getCommissionAmount)();
        if (driver.balance < minBalance) {
            server_2.io.to(`driver:${id}`).emit('balance:low', {
                balance: driver.balance,
                required: minBalance,
                message: `Балансыңыз аз калды: ${driver.balance} сом. Толуктаңыз!`,
            });
        }
        // Тарыхка: терс сумма менен
        server_1.prisma.topupRequest.create({
            data: {
                driverId: id,
                driverName: `${driver.firstName} ${driver.lastName}`,
                amount: -amount,
                status: 'APPROVED',
                note: 'Админ тарабынан алынды',
            },
        }).catch(() => { });
        return res.json({
            success: true,
            driverName: `${driver.firstName} ${driver.lastName}`,
            callsign: driver.callsign,
            newBalance: driver.balance,
            amount,
        });
    }
    catch (error) {
        console.error('Balance withdraw error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
});
// Admin: force set driver balance to exact amount (reset)
router.patch('/:id/balance-reset', auth_middleware_1.authenticateToken, async (req, res) => {
    if (!req.user || req.user.role === 'DRIVER') {
        return res.status(403).json({ error: 'Access denied.' });
    }
    try {
        const { value } = req.body;
        if (value === undefined || value === null) {
            return res.status(400).json({ error: 'value required' });
        }
        const driver = await server_1.prisma.driver.update({
            where: { id: req.params.id },
            data: { balance: Number(value) },
        });
        server_2.io.to(`driver:${driver.id}`).emit('balance:updated', { balance: driver.balance });
        return res.json({ success: true, driverName: `${driver.firstName} ${driver.lastName}`, newBalance: driver.balance });
    }
    catch (e) {
        return res.status(500).json({ error: 'Server error' });
    }
});
exports.default = router;
