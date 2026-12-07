"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireStaff = exports.isStaff = exports.authorizeRoles = exports.authenticateToken = void 0;
exports.verifyAppToken = verifyAppToken;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const SECRET = () => process.env.JWT_SECRET || 'secret';
/**
 * Токенди текшерүү.
 * Водитель: мөөнөтү бүткөн токен да кабыл алынат (кол тамгасы туура болсо) — улгайган водительдер колдонмодон
 * чыгып кайра кирбейт; ордуна жаңы токен `x-new-token` header'де кайтарылат, колдонмо аны өзү сактайт.
 * Админ/диспетчер: мөөнөтү бүтсө 401 — колдонмо refresh токен менен өзү жаңыртат.
 */
function verifyAppToken(token) {
    try {
        const decoded = jsonwebtoken_1.default.verify(token, SECRET(), { ignoreExpiration: true });
        const expired = decoded?.exp && decoded.exp * 1000 < Date.now();
        if (expired && decoded.role !== 'DRIVER')
            return null;
        return decoded;
    }
    catch {
        return null;
    }
}
// Жараксыз токендерди логго жазуу (мүнөтүнө бир жолудан көп эмес)
let lastAuthLog = 0;
let authFailures = 0;
function logAuthFailure(req) {
    authFailures++;
    const now = Date.now();
    if (now - lastAuthLog < 60000)
        return;
    lastAuthLog = now;
    console.warn(`🔒 Жараксыз токен (${authFailures} жолу): ${req.method} ${req.originalUrl?.split('?')[0]} — колдонмо өзү кайра кирет. JWT_SECRET алмашса ушундай болот.`);
    authFailures = 0;
}
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) {
        return res.status(401).json({ error: 'Access denied. No token provided.' });
    }
    const decoded = verifyAppToken(token);
    if (!decoded) {
        logAuthFailure(req);
        return res.status(401).json({ error: 'Invalid or expired token.' });
    }
    req.user = decoded;
    // Водительдин токени 7 күндөн аз калса же бүтсө — жаңысын беребиз
    if (decoded.role === 'DRIVER' && (!decoded.exp || decoded.exp * 1000 - Date.now() < 7 * 24 * 60 * 60 * 1000)) {
        const { iat, exp, ...claims } = decoded;
        res.setHeader('x-new-token', jsonwebtoken_1.default.sign(claims, SECRET(), { expiresIn: '30d' }));
    }
    next();
};
exports.authenticateToken = authenticateToken;
const authorizeRoles = (...roles) => {
    return (req, res, next) => {
        if (!req.user || !roles.includes(req.user.role)) {
            return res.status(403).json({ error: 'Access denied. Insufficient permissions.' });
        }
        next();
    };
};
exports.authorizeRoles = authorizeRoles;
/** Админ же диспетчер (водитель/клиент эмес) */
const isStaff = (user) => !!user && !!user.role && user.role !== 'DRIVER' && user.role !== 'CLIENT';
exports.isStaff = isStaff;
/** authenticateToken'дон кийин колдонулат: админ/диспетчер гана */
const requireStaff = (req, res, next) => {
    if (!(0, exports.isStaff)(req.user)) {
        return res.status(403).json({ error: 'Access denied. Insufficient permissions.' });
    }
    next();
};
exports.requireStaff = requireStaff;
