// ========================================
// SYSTÈME DE SÉCURITÉ ALGOWEAR
// ========================================
// 
// Cybersécurité complète avec :
// - Authentification multi-niveaux
// - Permissions granulaires
// - Double authentification (2FA)
// - Logs de traçabilité
// - Protection contre les failles
//
// ========================================

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const url = require('url');

// ========================================
// CONFIGURATION SÉCURITÉ
// ========================================

const CONFIG = {
    PORT: 3000,
    SECRET_KEY: crypto.randomBytes(32).toString('hex'),
    SESSION_DURATION: 3600000, // 1 heure
    MAX_LOGIN_ATTEMPTS: 3,
    LOCKOUT_DURATION: 900000, // 15 minutes
    DATA_FILE: 'algowear-data.json',
    USERS_FILE: 'algowear-users.json',
    LOGS_FILE: 'algowear-logs.txt',
    ENABLE_2FA: true
};

// ========================================
// RÔLES ET PERMISSIONS
// ========================================

const ROLES = {
    ADMIN: {
        name: 'Administrateur',
        permissions: [
            'CREATE_STORE', 'READ_STORE', 'UPDATE_STORE', 'DELETE_STORE',
            'CREATE_PRODUCT', 'READ_PRODUCT', 'UPDATE_PRODUCT', 'DELETE_PRODUCT',
            'MANAGE_USERS', 'VIEW_LOGS', 'EXPORT_DATA', 'IMPORT_DATA',
            'SECURITY_SETTINGS', 'SYSTEM_ADMIN'
        ]
    },
    PME_OWNER: {
        name: 'Propriétaire PME',
        permissions: [
            'CREATE_STORE', 'READ_STORE', 'UPDATE_STORE',
            'CREATE_PRODUCT', 'READ_PRODUCT', 'UPDATE_PRODUCT', 'DELETE_PRODUCT',
            'EXPORT_DATA'
        ]
    },
    PME_EMPLOYEE: {
        name: 'Employé PME',
        permissions: [
            'READ_STORE', 'CREATE_PRODUCT', 'READ_PRODUCT', 'UPDATE_PRODUCT'
        ]
    },
    CLIENT: {
        name: 'Client',
        permissions: [
            'READ_STORE', 'READ_PRODUCT'
        ]
    }
};

// ========================================
// BASE DE DONNÉES
// ========================================

let database = {
    stores: [],
    products: [],
    users: [],
    sessions: {},
    loginAttempts: {},
    twoFactorCodes: {}
};

// Utilisateur admin par défaut
const DEFAULT_ADMIN = {
    id: 'admin-001',
    username: 'admin',
    password: hashPassword('Admin@2024!'), // À changer immédiatement !
    email: 'admin@algowear.local',
    role: 'ADMIN',
    twoFactorEnabled: true,
    createdAt: new Date().toISOString(),
    lastLogin: null,
    isActive: true
};

// ========================================
// FONCTIONS DE SÉCURITÉ
// ========================================

function hashPassword(password) {
    return crypto.createHash('sha256').update(password + CONFIG.SECRET_KEY).digest('hex');
}

function generateToken() {
    return crypto.randomBytes(32).toString('hex');
}

function generate2FACode() {
    return Math.floor(100000 + Math.random() * 900000).toString();
}

function validateInput(input, type) {
    // Protection contre injection SQL/XSS
    const validations = {
        username: /^[a-zA-Z0-9_-]{3,20}$/,
        email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
        productName: /^[a-zA-Z0-9àéèêëïôùûüç\s'-]{2,100}$/,
        price: /^\d+(\.\d{1,2})?$/,
        phone: /^[\d\s+()-]{10,20}$/
    };
    
    if (!validations[type]) return true;
    return validations[type].test(input);
}

function sanitizeInput(input) {
    if (typeof input !== 'string') return input;
    
    // Protection XSS
    return input
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#x27;')
        .replace(/\//g, '&#x2F;');
}

function checkPermission(session, permission) {
    if (!session || !session.user) return false;
    
    const userRole = ROLES[session.user.role];
    if (!userRole) return false;
    
    return userRole.permissions.includes(permission);
}

// ========================================
// LOGS ET TRAÇABILITÉ
// ========================================

function log(level, message, userId = null, ip = null) {
    const timestamp = new Date().toISOString();
    const logEntry = `[${timestamp}] [${level}] ${userId ? `[USER:${userId}]` : ''} ${ip ? `[IP:${ip}]` : ''} ${message}\n`;
    
    // Console
    console.log(logEntry.trim());
    
    // Fichier
    fs.appendFileSync(CONFIG.LOGS_FILE, logEntry);
    
    // Bash trace
    console.log(`\x1b[36m[TRACE]\x1b[0m ${message}`);
}

function logSecurityEvent(event, userId, ip, details = {}) {
    const entry = {
        timestamp: new Date().toISOString(),
        event,
        userId,
        ip,
        details
    };
    
    log('SECURITY', `${event} - ${JSON.stringify(details)}`, userId, ip);
}

// ========================================
// AUTHENTIFICATION
// ========================================

function login(username, password, ip) {
    log('INFO', `Tentative de connexion : ${username}`, null, ip);
    
    // Vérifier verrouillage
    if (database.loginAttempts[username]) {
        const attempts = database.loginAttempts[username];
        if (attempts.count >= CONFIG.MAX_LOGIN_ATTEMPTS) {
            const timeSinceLock = Date.now() - attempts.lockoutTime;
            if (timeSinceLock < CONFIG.LOCKOUT_DURATION) {
                logSecurityEvent('LOGIN_BLOCKED', username, ip, { reason: 'Account locked' });
                return { error: 'Compte verrouillé. Réessayez dans 15 minutes.' };
            } else {
                // Déverrouiller
                delete database.loginAttempts[username];
            }
        }
    }
    
    // Chercher utilisateur
    const user = database.users.find(u => u.username === username);
    
    if (!user) {
        recordFailedLogin(username, ip);
        return { error: 'Identifiants invalides' };
    }
    
    if (!user.isActive) {
        logSecurityEvent('LOGIN_BLOCKED', user.id, ip, { reason: 'Account disabled' });
        return { error: 'Compte désactivé' };
    }
    
    // Vérifier mot de passe
    const hashedPassword = hashPassword(password);
    if (user.password !== hashedPassword) {
        recordFailedLogin(username, ip);
        return { error: 'Identifiants invalides' };
    }
    
    // Réinitialiser tentatives
    delete database.loginAttempts[username];
    
    // 2FA activé ?
    if (user.twoFactorEnabled && CONFIG.ENABLE_2FA) {
        const code = generate2FACode();
        database.twoFactorCodes[user.id] = {
            code,
            expiresAt: Date.now() + 300000 // 5 minutes
        };
        
        log('INFO', `Code 2FA généré pour ${username}`, user.id, ip);
        console.log(`\x1b[33m[2FA] Code pour ${username}: ${code}\x1b[0m`);
        
        return {
            requires2FA: true,
            userId: user.id,
            message: 'Code 2FA envoyé (vérifiez les logs serveur)'
        };
    }
    
    // Créer session
    return createSession(user, ip);
}

function verify2FA(userId, code, ip) {
    const storedCode = database.twoFactorCodes[userId];
    
    if (!storedCode) {
        return { error: 'Code expiré ou invalide' };
    }
    
    if (Date.now() > storedCode.expiresAt) {
        delete database.twoFactorCodes[userId];
        logSecurityEvent('2FA_EXPIRED', userId, ip);
        return { error: 'Code expiré' };
    }
    
    if (storedCode.code !== code) {
        logSecurityEvent('2FA_FAILED', userId, ip);
        return { error: 'Code incorrect' };
    }
    
    // Code valide
    delete database.twoFactorCodes[userId];
    
    const user = database.users.find(u => u.id === userId);
    return createSession(user, ip);
}

function createSession(user, ip) {
    const token = generateToken();
    const session = {
        token,
        user: {
            id: user.id,
            username: user.username,
            email: user.email,
            role: user.role
        },
        createdAt: Date.now(),
        ip,
        expiresAt: Date.now() + CONFIG.SESSION_DURATION
    };
    
    database.sessions[token] = session;
    
    // Mettre à jour dernière connexion
    user.lastLogin = new Date().toISOString();
    saveData();
    
    logSecurityEvent('LOGIN_SUCCESS', user.id, ip);
    
    return {
        success: true,
        token,
        user: session.user,
        expiresAt: session.expiresAt
    };
}

function recordFailedLogin(username, ip) {
    if (!database.loginAttempts[username]) {
        database.loginAttempts[username] = { count: 0 };
    }
    
    database.loginAttempts[username].count++;
    
    if (database.loginAttempts[username].count >= CONFIG.MAX_LOGIN_ATTEMPTS) {
        database.loginAttempts[username].lockoutTime = Date.now();
        logSecurityEvent('ACCOUNT_LOCKED', username, ip, {
            attempts: database.loginAttempts[username].count
        });
    } else {
        logSecurityEvent('LOGIN_FAILED', username, ip, {
            attempts: database.loginAttempts[username].count
        });
    }
}

function validateSession(token) {
    const session = database.sessions[token];
    
    if (!session) return null;
    
    if (Date.now() > session.expiresAt) {
        delete database.sessions[token];
        return null;
    }
    
    return session;
}

function logout(token, ip) {
    const session = database.sessions[token];
    if (session) {
        logSecurityEvent('LOGOUT', session.user.id, ip);
        delete database.sessions[token];
    }
}

// ========================================
// VALIDATION PRODUIT (ASSERTIONS)
// ========================================

function validateProduct(product) {
    const errors = [];
    
    // Nom (obligatoire, 2-100 caractères, alphanumériques + accents)
    if (!product.name || product.name.trim() === '') {
        errors.push('Le nom est obligatoire');
    } else if (!validateInput(product.name, 'productName')) {
        errors.push('Nom invalide (2-100 caractères, lettres et chiffres uniquement)');
    }
    
    // Prix (obligatoire, nombre positif)
    if (product.price === undefined || product.price === null) {
        errors.push('Le prix est obligatoire');
    } else if (typeof product.price !== 'number' || product.price <= 0) {
        errors.push('Le prix doit être un nombre positif');
    } else if (product.price > 999999) {
        errors.push('Prix trop élevé (maximum 999999€)');
    }
    
    // Catégorie (obligatoire, valeur fixe)
    const validCategories = ['haut', 'bas', 'robe', 'manteau', 'ensemble'];
    if (!product.category || !validCategories.includes(product.category)) {
        errors.push(`Catégorie invalide. Valeurs autorisées : ${validCategories.join(', ')}`);
    }
    
    // Stock (obligatoire, valeur fixe)
    const validStocks = ['available', 'low', 'out'];
    if (!product.stock || !validStocks.includes(product.stock)) {
        errors.push(`Stock invalide. Valeurs autorisées : ${validStocks.join(', ')}`);
    }
    
    // Quantité (optionnel mais si présent doit être >= 0)
    if (product.quantity !== undefined && product.quantity !== null) {
        if (typeof product.quantity !== 'number' || product.quantity < 0) {
            errors.push('La quantité doit être un nombre positif ou zéro');
        }
    }
    
    // Tailles (optionnel mais si présent doit être non vide)
    if (product.sizes && product.sizes.trim() === '') {
        errors.push('Les tailles ne peuvent pas être vides si spécifiées');
    }
    
    // Photo (optionnel mais si présent doit être base64 valide)
    if (product.photo) {
        if (!product.photo.startsWith('data:image/')) {
            errors.push('Format de photo invalide (doit être base64)');
        }
        // Limite taille photo à 5 Mo
        if (product.photo.length > 5 * 1024 * 1024) {
            errors.push('Photo trop grande (maximum 5 Mo)');
        }
    }
    
    // Marque (optionnel mais limité en longueur)
    if (product.brand && product.brand.length > 100) {
        errors.push('Nom de marque trop long (maximum 100 caractères)');
    }
    
    // Matière (optionnel mais limité en longueur)
    if (product.material && product.material.length > 200) {
        errors.push('Description de matière trop longue (maximum 200 caractères)');
    }
    
    return {
        isValid: errors.length === 0,
        errors
    };
}

// ========================================
// GESTION DONNÉES
// ========================================

function loadData() {
    // Charger données principales
    if (fs.existsSync(CONFIG.DATA_FILE)) {
        try {
            const data = fs.readFileSync(CONFIG.DATA_FILE, 'utf8');
            const parsed = JSON.parse(data);
            database.stores = parsed.stores || [];
            database.products = parsed.products || [];
            log('INFO', `Données chargées : ${database.stores.length} magasin(s), ${database.products.length} produit(s)`);
        } catch (error) {
            log('ERROR', `Erreur chargement données : ${error.message}`);
        }
    }
    
    // Charger utilisateurs
    if (fs.existsSync(CONFIG.USERS_FILE)) {
        try {
            const data = fs.readFileSync(CONFIG.USERS_FILE, 'utf8');
            database.users = JSON.parse(data);
            log('INFO', `${database.users.length} utilisateur(s) chargé(s)`);
        } catch (error) {
            log('ERROR', `Erreur chargement utilisateurs : ${error.message}`);
        }
    } else {
        // Créer admin par défaut
        database.users = [DEFAULT_ADMIN];
        saveUsers();
        log('INFO', 'Utilisateur admin créé par défaut');
        console.log('\x1b[31m[IMPORTANT] Mot de passe admin par défaut : Admin@2024!\x1b[0m');
        console.log('\x1b[31m[IMPORTANT] Changez-le immédiatement !\x1b[0m');
    }
}

function saveData() {
    const data = {
        stores: database.stores,
        products: database.products
    };
    fs.writeFileSync(CONFIG.DATA_FILE, JSON.stringify(data, null, 2));
}

function saveUsers() {
    fs.writeFileSync(CONFIG.USERS_FILE, JSON.stringify(database.users, null, 2));
}

// ========================================
// SERVEUR HTTP
// ========================================

const server = http.createServer((req, res) => {
    const parsedUrl = url.parse(req.url, true);
    const pathname = parsedUrl.pathname;
    const ip = req.headers['x-forwarded-for'] || req.connection.remoteAddress;
    
    // CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    
    if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
    }
    
    // Extraire token
    const authHeader = req.headers.authorization;
    const token = authHeader ? authHeader.replace('Bearer ', '') : null;
    const session = token ? validateSession(token) : null;
    
    // ==========================================
    // AUTHENTIFICATION
    // ==========================================
    
    if (pathname === '/api/auth/login' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
            try {
                const { username, password } = JSON.parse(body);
                const result = login(username, password, ip);
                
                res.writeHead(result.error ? 401 : 200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(result));
            } catch (error) {
                log('ERROR', `Erreur login : ${error.message}`, null, ip);
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Requête invalide' }));
            }
        });
        return;
    }
    
    if (pathname === '/api/auth/verify-2fa' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
            try {
                const { userId, code } = JSON.parse(body);
                const result = verify2FA(userId, code, ip);
                
                res.writeHead(result.error ? 401 : 200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(result));
            } catch (error) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Requête invalide' }));
            }
        });
        return;
    }
    
    if (pathname === '/api/auth/logout' && req.method === 'POST') {
        logout(token, ip);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true }));
        return;
    }
    
    // ==========================================
    // ROUTES PROTÉGÉES
    // ==========================================
    
    // Toutes les autres routes nécessitent authentification
    if (!session) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Non authentifié' }));
        return;
    }
    
    // Produits - GET
    if (pathname === '/api/products' && req.method === 'GET') {
        if (!checkPermission(session, 'READ_PRODUCT')) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Permission refusée' }));
            return;
        }
        
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(database.products));
        return;
    }
    
    // Produits - POST (avec validation)
    if (pathname === '/api/product' && req.method === 'POST') {
        if (!checkPermission(session, 'CREATE_PRODUCT')) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Permission refusée' }));
            logSecurityEvent('PERMISSION_DENIED', session.user.id, ip, { action: 'CREATE_PRODUCT' });
            return;
        }
        
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
            try {
                const product = JSON.parse(body);
                
                // VALIDATION (ASSERTIONS)
                const validation = validateProduct(product);
                
                if (!validation.isValid) {
                    log('WARN', `Produit invalide : ${validation.errors.join(', ')}`, session.user.id, ip);
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        error: 'Validation échouée',
                        details: validation.errors
                    }));
                    return;
                }
                
                // Sanitize
                product.name = sanitizeInput(product.name);
                product.brand = product.brand ? sanitizeInput(product.brand) : '';
                product.material = product.material ? sanitizeInput(product.material) : '';
                
                // Ajouter metadata
                product.id = Date.now();
                product.addedAt = new Date().toISOString();
                product.addedBy = session.user.id;
                
                database.products.push(product);
                saveData();
                
                // TRACE BASH
                log('SUCCESS', `✅ Produit ajouté : "${product.name}" (${product.price}€) - ID: ${product.id}`, session.user.id, ip);
                console.log(`\x1b[32m[PRODUCT_ADDED]\x1b[0m ${product.name} par ${session.user.username}`);
                
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    product,
                    message: `✅ Produit "${product.name}" ajouté avec succès (ID: ${product.id})`
                }));
            } catch (error) {
                log('ERROR', `Erreur ajout produit : ${error.message}`, session.user.id, ip);
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Données invalides' }));
            }
        });
        return;
    }
    
    // Logs - Admin uniquement
    if (pathname === '/api/logs' && req.method === 'GET') {
        if (!checkPermission(session, 'VIEW_LOGS')) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Permission refusée' }));
            return;
        }
        
        const logs = fs.readFileSync(CONFIG.LOGS_FILE, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end(logs);
        return;
    }
    
    // Route par défaut
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Route non trouvée' }));
});

// ========================================
// DÉMARRAGE
// ========================================

loadData();

server.listen(CONFIG.PORT, () => {
    console.log('\n========================================');
    console.log('🔒 SERVEUR SÉCURISÉ ALGOWEAR');
    console.log('========================================\n');
    console.log(`🌐 Port : ${CONFIG.PORT}`);
    console.log(`🔐 2FA : ${CONFIG.ENABLE_2FA ? 'Activé' : 'Désactivé'}`);
    console.log(`📊 Utilisateurs : ${database.users.length}`);
    console.log(`📦 Produits : ${database.products.length}`);
    console.log(`🏪 Magasins : ${database.stores.length}`);
    console.log('\n🔑 Identifiants admin par défaut :');
    console.log('   Username : admin');
    console.log('   Password : Admin@2024!');
    console.log('\n⚠️  CHANGEZ LE MOT DE PASSE IMMÉDIATEMENT !');
    console.log('\n========================================\n');
});

process.on('SIGINT', () => {
    console.log('\n🛑 Arrêt du serveur...');
    saveData();
    saveUsers();
    log('INFO', 'Serveur arrêté');
    process.exit(0);
});
