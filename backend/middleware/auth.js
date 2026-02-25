/**
 * SmartPark – JWT Authentication Middleware
 */

const jwt = require('jsonwebtoken');
require('dotenv').config();

const JWT_SECRET = process.env.JWT_SECRET || 'smartpark_secret';

/**
 * requireAuth – verifies JWT from Authorization header.
 * Attaches decoded payload to req.user.
 */
function requireAuth(req, res, next) {
    const header = req.headers['authorization'];
    if (!header || !header.startsWith('Bearer ')) {
        return res.status(401).json({ ok: false, msg: 'No token provided.' });
    }
    const token = header.slice(7);
    try {
        req.user = jwt.verify(token, JWT_SECRET);
        next();
    } catch (err) {
        return res.status(401).json({ ok: false, msg: 'Invalid or expired token.' });
    }
}

/**
 * requireAdmin – extends requireAuth; rejects non-admin roles.
 */
function requireAdmin(req, res, next) {
    requireAuth(req, res, () => {
        if (req.user.role !== 'admin') {
            return res.status(403).json({ ok: false, msg: 'Admin access required.' });
        }
        next();
    });
}

/**
 * signToken – creates a signed JWT for a user.
 */
function signToken(payload) {
    return jwt.sign(payload, JWT_SECRET, {
        expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    });
}

module.exports = { requireAuth, requireAdmin, signToken };
