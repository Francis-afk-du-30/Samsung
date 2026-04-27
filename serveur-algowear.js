// ========================================
// SERVEUR LOCAL ALGOWEAR
// ========================================
// 
// Ce serveur permet de synchroniser automatiquement
// les données entre plusieurs PME et le site client
//
// ========================================

const http = require('http');
const fs = require('fs');
const path = require('path');

// Configuration
const PORT = 3000;
const DATA_FILE = 'algowear-data.json';

// Base de données en mémoire
let database = {
    stores: [],      // Liste de tous les magasins PME
    products: []     // Liste de tous les produits
};

// Charger les données au démarrage
if (fs.existsSync(DATA_FILE)) {
    try {
        const data = fs.readFileSync(DATA_FILE, 'utf8');
        database = JSON.parse(data);
        console.log(`✅ Données chargées : ${database.stores.length} magasin(s), ${database.products.length} produit(s)`);
    } catch (error) {
        console.error('❌ Erreur de chargement des données:', error);
    }
} else {
    console.log('📝 Nouveau fichier de données créé');
    saveData();
}

// Sauvegarder les données
function saveData() {
    fs.writeFileSync(DATA_FILE, JSON.stringify(database, null, 2));
    console.log('💾 Données sauvegardées');
}

// Types MIME
const mimeTypes = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon'
};

// Créer le serveur
const server = http.createServer((req, res) => {
    console.log(`📥 ${req.method} ${req.url}`);

    // CORS headers pour permettre les requêtes cross-origin
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
    }

    // ==========================================
    // API ENDPOINTS
    // ==========================================

    // GET /api/stores - Récupérer tous les magasins
    if (req.url === '/api/stores' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(database.stores));
        return;
    }

    // GET /api/products - Récupérer tous les produits
    if (req.url === '/api/products' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(database.products));
        return;
    }

    // POST /api/store - Ajouter/Mettre à jour un magasin
    if (req.url === '/api/store' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', () => {
            try {
                const store = JSON.parse(body);
                
                // Vérifier si le magasin existe déjà
                const existingIndex = database.stores.findIndex(s => s.id === store.id);
                
                if (existingIndex !== -1) {
                    // Mettre à jour
                    database.stores[existingIndex] = store;
                    console.log(`✏️ Magasin mis à jour : ${store.name}`);
                } else {
                    // Ajouter
                    database.stores.push(store);
                    console.log(`➕ Nouveau magasin ajouté : ${store.name}`);
                }
                
                saveData();
                
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, store }));
            } catch (error) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Données invalides' }));
            }
        });
        return;
    }

    // POST /api/product - Ajouter un produit
    if (req.url === '/api/product' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', () => {
            try {
                const product = JSON.parse(body);
                product.id = Date.now(); // ID unique
                product.addedAt = new Date().toISOString();
                
                database.products.push(product);
                saveData();
                
                console.log(`➕ Nouveau produit ajouté : ${product.name} (${product.storeName})`);
                
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, product }));
            } catch (error) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Données invalides' }));
            }
        });
        return;
    }

    // DELETE /api/product/:id - Supprimer un produit
    if (req.url.startsWith('/api/product/') && req.method === 'DELETE') {
        const productId = parseInt(req.url.split('/')[3]);
        
        const initialLength = database.products.length;
        database.products = database.products.filter(p => p.id !== productId);
        
        if (database.products.length < initialLength) {
            saveData();
            console.log(`🗑️ Produit supprimé : ID ${productId}`);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true }));
        } else {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Produit non trouvé' }));
        }
        return;
    }

    // GET /api/export - Exporter toutes les données
    if (req.url === '/api/export' && req.method === 'GET') {
        res.writeHead(200, { 
            'Content-Type': 'application/json',
            'Content-Disposition': 'attachment; filename="algowear-export.json"'
        });
        res.end(JSON.stringify(database, null, 2));
        console.log('📥 Données exportées');
        return;
    }

    // POST /api/import - Importer des données
    if (req.url === '/api/import' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', () => {
            try {
                const importedData = JSON.parse(body);
                database = importedData;
                saveData();
                
                console.log(`📤 Données importées : ${database.stores.length} magasin(s), ${database.products.length} produit(s)`);
                
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true }));
            } catch (error) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Données invalides' }));
            }
        });
        return;
    }

    // ==========================================
    // SERVIR LES FICHIERS HTML
    // ==========================================

    let filePath = '.' + req.url;
    if (filePath === './') {
        filePath = './algowear.html';
    }

    const extname = String(path.extname(filePath)).toLowerCase();
    const contentType = mimeTypes[extname] || 'application/octet-stream';

    fs.readFile(filePath, (error, content) => {
        if (error) {
            if (error.code === 'ENOENT') {
                res.writeHead(404, { 'Content-Type': 'text/html' });
                res.end('<h1>404 - Fichier non trouvé</h1>', 'utf-8');
            } else {
                res.writeHead(500);
                res.end('Erreur serveur: ' + error.code);
            }
        } else {
            res.writeHead(200, { 'Content-Type': contentType });
            res.end(content, 'utf-8');
        }
    });
});

// Démarrer le serveur
server.listen(PORT, () => {
    console.log('');
    console.log('========================================');
    console.log('🚀 SERVEUR ALGOWEAR DÉMARRÉ !');
    console.log('========================================');
    console.log('');
    console.log(`🌐 Site client :       http://localhost:${PORT}/algowear.html`);
    console.log(`🏪 Interface PME :     http://localhost:${PORT}/algowear-pme.html`);
    console.log(`📊 API disponible :    http://localhost:${PORT}/api/`);
    console.log('');
    console.log('📡 Endpoints disponibles :');
    console.log('   GET    /api/stores      - Liste des magasins');
    console.log('   GET    /api/products    - Liste des produits');
    console.log('   POST   /api/store       - Ajouter/modifier un magasin');
    console.log('   POST   /api/product     - Ajouter un produit');
    console.log('   DELETE /api/product/:id - Supprimer un produit');
    console.log('   GET    /api/export      - Exporter les données');
    console.log('   POST   /api/import      - Importer des données');
    console.log('');
    console.log('⏹️  Pour arrêter : Ctrl + C');
    console.log('========================================');
    console.log('');
});

// Gestion de l'arrêt propre
process.on('SIGINT', () => {
    console.log('\n\n🛑 Arrêt du serveur...');
    saveData();
    console.log('✅ Données sauvegardées');
    console.log('👋 À bientôt !\n');
    process.exit(0);
});

