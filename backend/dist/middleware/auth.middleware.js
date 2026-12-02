"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireStaff = exports.isStaff = exports.authorizeRoles = exports.authenticateToken = void 0;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) {
        return res.status(401).json({ error: 'Access denied. No token provided.' });
    }
    try {
        const decoded = jsonwebtoken_1.default.verify(token, process.env.JWT_SECRET || 'secret');
        req.user = decoded;
        next();
    }
    catch (error) {
        return res.status(403).json({ error: 'Invalid or expired token.' });
    }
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
