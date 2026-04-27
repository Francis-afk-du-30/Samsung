// ========================================
// SCRIPT AUTO-TÉLÉCHARGEMENT & MISE À JOUR
// ========================================
//
// Ce script télécharge automatiquement les fichiers
// et les place au bon endroit sans intervention manuelle
//
// ========================================

const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');

// Configuration
const CONFIG = {
    DOWNLOAD_DIR: './', // Dossier de destination
    BACKUP_DIR: './backups',
    FILES: [
        {
            name: 'algowear.html',
            url: null, // À définir
            backup: true
        },
        {
            name: 'algowear-pme.html',
            url: null,
            backup: true
        },
        {
            name: 'serveur-secure.js',
            url: null,
            backup: true
        }
    ]
};

// ========================================
// FONCTIONS UTILITAIRES
// ========================================

function log(message, type = 'INFO') {
    const timestamp = new Date().toISOString();
    const colors = {
        'INFO': '\x1b[36m',
        'SUCCESS': '\x1b[32m',
        'WARN': '\x1b[33m',
        'ERROR': '\x1b[31m'
    };
    
    const color = colors[type] || '\x1b[0m';
    console.log(`${color}[${type}]\x1b[0m [${timestamp}] ${message}`);
}

function createBackupDir() {
    if (!fs.existsSync(CONFIG.BACKUP_DIR)) {
        fs.mkdirSync(CONFIG.BACKUP_DIR, { recursive: true });
        log(`Dossier de sauvegarde créé : ${CONFIG.BACKUP_DIR}`, 'INFO');
    }
}

function backupFile(filename) {
    const sourcePath = path.join(CONFIG.DOWNLOAD_DIR, filename);
    
    if (!fs.existsSync(sourcePath)) {
        log(`Fichier introuvable pour sauvegarde : ${filename}`, 'WARN');
        return false;
    }
    
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(CONFIG.BACKUP_DIR, `${filename}.${timestamp}.bak`);
    
    try {
        fs.copyFileSync(sourcePath, backupPath);
        log(`✅ Sauvegarde créée : ${backupPath}`, 'SUCCESS');
        return true;
    } catch (error) {
        log(`❌ Erreur sauvegarde ${filename} : ${error.message}`, 'ERROR');
        return false;
    }
}

function downloadFile(fileConfig) {
    return new Promise((resolve, reject) => {
        log(`📥 Téléchargement : ${fileConfig.name}...`, 'INFO');
        
        if (!fileConfig.url) {
            log(`⚠️ URL non définie pour ${fileConfig.name}`, 'WARN');
            resolve(false);
            return;
        }
        
        const protocol = fileConfig.url.startsWith('https') ? https : http;
        const destPath = path.join(CONFIG.DOWNLOAD_DIR, fileConfig.name);
        
        // Backup si fichier existe
        if (fileConfig.backup && fs.existsSync(destPath)) {
            backupFile(fileConfig.name);
        }
        
        const file = fs.createWriteStream(destPath);
        
        protocol.get(fileConfig.url, (response) => {
            if (response.statusCode !== 200) {
                log(`❌ Erreur HTTP ${response.statusCode} pour ${fileConfig.name}`, 'ERROR');
                reject(new Error(`HTTP ${response.statusCode}`));
                return;
            }
            
            response.pipe(file);
            
            file.on('finish', () => {
                file.close(() => {
                    log(`✅ Téléchargé : ${fileConfig.name}`, 'SUCCESS');
                    resolve(true);
                });
            });
        }).on('error', (error) => {
            fs.unlink(destPath, () => {});
            log(`❌ Erreur téléchargement ${fileConfig.name} : ${error.message}`, 'ERROR');
            reject(error);
        });
    });
}

async function downloadAll() {
    log('🚀 Démarrage téléchargement automatique', 'INFO');
    createBackupDir();
    
    let successCount = 0;
    let errorCount = 0;
    
    for (const fileConfig of CONFIG.FILES) {
        try {
            const result = await downloadFile(fileConfig);
            if (result) successCount++;
        } catch (error) {
            errorCount++;
        }
    }
    
    log(`\n📊 Résumé :`, 'INFO');
    log(`   ✅ Réussis : ${successCount}`, 'SUCCESS');
    log(`   ❌ Échecs : ${errorCount}`, 'ERROR');
    log(`   📁 Total : ${CONFIG.FILES.length}`, 'INFO');
}

// ========================================
// SURVEILLANCE FICHIERS (WATCH)
// ========================================

function watchFiles() {
    log('👀 Surveillance des fichiers activée', 'INFO');
    
    CONFIG.FILES.forEach(fileConfig => {
        const filePath = path.join(CONFIG.DOWNLOAD_DIR, fileConfig.name);
        
        if (fs.existsSync(filePath)) {
            fs.watch(filePath, (eventType, filename) => {
                if (eventType === 'change') {
                    log(`📝 Fichier modifié : ${filename}`, 'INFO');
                    
                    // Auto-sauvegarde
                    if (fileConfig.backup) {
                        setTimeout(() => {
                            backupFile(filename);
                        }, 1000);
                    }
                }
            });
        }
    });
}

// ========================================
// COPIE LOCALE (sans téléchargement)
// ========================================

function copyLocalFile(source, destination) {
    try {
        const destPath = path.join(CONFIG.DOWNLOAD_DIR, destination);
        
        // Backup si existe
        if (fs.existsSync(destPath)) {
            backupFile(destination);
        }
        
        fs.copyFileSync(source, destPath);
        log(`✅ Copié : ${source} → ${destination}`, 'SUCCESS');
        return true;
    } catch (error) {
        log(`❌ Erreur copie ${source} : ${error.message}`, 'ERROR');
        return false;
    }
}

// ========================================
// MISE À JOUR AUTOMATIQUE DEPUIS DOSSIER
// ========================================

function autoUpdate(sourceDir) {
    log(`🔄 Mise à jour automatique depuis ${sourceDir}`, 'INFO');
    
    CONFIG.FILES.forEach(fileConfig => {
        const sourcePath = path.join(sourceDir, fileConfig.name);
        
        if (fs.existsSync(sourcePath)) {
            copyLocalFile(sourcePath, fileConfig.name);
        } else {
            log(`⚠️ Fichier introuvable : ${sourcePath}`, 'WARN');
        }
    });
}

// ========================================
// VÉRIFICATION INTÉGRITÉ
// ========================================

const crypto = require('crypto');

function getFileHash(filepath) {
    const fileBuffer = fs.readFileSync(filepath);
    const hashSum = crypto.createHash('sha256');
    hashSum.update(fileBuffer);
    return hashSum.digest('hex');
}

function verifyIntegrity() {
    log('🔍 Vérification intégrité des fichiers', 'INFO');
    
    const hashes = {};
    
    CONFIG.FILES.forEach(fileConfig => {
        const filePath = path.join(CONFIG.DOWNLOAD_DIR, fileConfig.name);
        
        if (fs.existsSync(filePath)) {
            const hash = getFileHash(filePath);
            hashes[fileConfig.name] = hash;
            log(`   ${fileConfig.name}: ${hash.substring(0, 16)}...`, 'INFO');
        } else {
            log(`   ${fileConfig.name}: MANQUANT`, 'WARN');
        }
    });
    
    // Sauvegarder hashes
    fs.writeFileSync('file-hashes.json', JSON.stringify(hashes, null, 2));
    log('✅ Hashes sauvegardés dans file-hashes.json', 'SUCCESS');
}

// ========================================
// RESTAURATION DEPUIS BACKUP
// ========================================

function listBackups(filename) {
    const backups = fs.readdirSync(CONFIG.BACKUP_DIR)
        .filter(file => file.startsWith(filename))
        .sort()
        .reverse();
    
    log(`📋 Sauvegardes disponibles pour ${filename} :`, 'INFO');
    backups.forEach((backup, index) => {
        log(`   ${index + 1}. ${backup}`, 'INFO');
    });
    
    return backups;
}

function restoreBackup(filename, backupIndex = 0) {
    const backups = listBackups(filename);
    
    if (backups.length === 0) {
        log(`❌ Aucune sauvegarde disponible pour ${filename}`, 'ERROR');
        return false;
    }
    
    const backupFile = backups[backupIndex];
    const backupPath = path.join(CONFIG.BACKUP_DIR, backupFile);
    const destPath = path.join(CONFIG.DOWNLOAD_DIR, filename);
    
    try {
        fs.copyFileSync(backupPath, destPath);
        log(`✅ Restauré : ${backupFile} → ${filename}`, 'SUCCESS');
        return true;
    } catch (error) {
        log(`❌ Erreur restauration : ${error.message}`, 'ERROR');
        return false;
    }
}

// ========================================
// SYNCHRONISATION BIDIRECTIONNELLE
// ========================================

function syncFiles(remoteDir, localDir) {
    log(`🔄 Synchronisation ${remoteDir} ↔ ${localDir}`, 'INFO');
    
    CONFIG.FILES.forEach(fileConfig => {
        const remotePath = path.join(remoteDir, fileConfig.name);
        const localPath = path.join(localDir, fileConfig.name);
        
        if (!fs.existsSync(remotePath) && !fs.existsSync(localPath)) {
            log(`⚠️ Fichier absent des deux côtés : ${fileConfig.name}`, 'WARN');
            return;
        }
        
        if (!fs.existsSync(remotePath)) {
            // Copier local → remote
            fs.copyFileSync(localPath, remotePath);
            log(`📤 Copié vers remote : ${fileConfig.name}`, 'SUCCESS');
            return;
        }
        
        if (!fs.existsSync(localPath)) {
            // Copier remote → local
            fs.copyFileSync(remotePath, localPath);
            log(`📥 Copié vers local : ${fileConfig.name}`, 'SUCCESS');
            return;
        }
        
        // Les deux existent : comparer timestamps
        const remoteStats = fs.statSync(remotePath);
        const localStats = fs.statSync(localPath);
        
        if (remoteStats.mtime > localStats.mtime) {
            // Remote plus récent
            backupFile(fileConfig.name);
            fs.copyFileSync(remotePath, localPath);
            log(`📥 Mise à jour local : ${fileConfig.name}`, 'SUCCESS');
        } else if (localStats.mtime > remoteStats.mtime) {
            // Local plus récent
            fs.copyFileSync(localPath, remotePath);
            log(`📤 Mise à jour remote : ${fileConfig.name}`, 'SUCCESS');
        } else {
            log(`✅ Synchronisé : ${fileConfig.name}`, 'SUCCESS');
        }
    });
}

// ========================================
// MENU INTERACTIF
// ========================================

const readline = require('readline');
const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

function showMenu() {
    console.log('\n========================================');
    console.log('📦 ALGOWEAR - GESTION FICHIERS');
    console.log('========================================\n');
    console.log('1. Télécharger tous les fichiers');
    console.log('2. Mettre à jour depuis dossier');
    console.log('3. Activer surveillance fichiers');
    console.log('4. Vérifier intégrité');
    console.log('5. Lister sauvegardes');
    console.log('6. Restaurer sauvegarde');
    console.log('7. Synchroniser deux dossiers');
    console.log('8. Quitter\n');
    
    rl.question('Votre choix : ', (answer) => {
        handleChoice(answer);
    });
}

function handleChoice(choice) {
    switch(choice) {
        case '1':
            downloadAll().then(() => showMenu());
            break;
        case '2':
            rl.question('Dossier source : ', (sourceDir) => {
                autoUpdate(sourceDir);
                showMenu();
            });
            break;
        case '3':
            watchFiles();
            showMenu();
            break;
        case '4':
            verifyIntegrity();
            showMenu();
            break;
        case '5':
            rl.question('Nom du fichier : ', (filename) => {
                listBackups(filename);
                showMenu();
            });
            break;
        case '6':
            rl.question('Nom du fichier : ', (filename) => {
                rl.question('Index sauvegarde (0 = plus récent) : ', (index) => {
                    restoreBackup(filename, parseInt(index));
                    showMenu();
                });
            });
            break;
        case '7':
            rl.question('Dossier 1 : ', (dir1) => {
                rl.question('Dossier 2 : ', (dir2) => {
                    syncFiles(dir1, dir2);
                    showMenu();
                });
            });
            break;
        case '8':
            log('👋 Au revoir !', 'INFO');
            rl.close();
            process.exit(0);
            break;
        default:
            log('❌ Choix invalide', 'ERROR');
            showMenu();
    }
}

// ========================================
// DÉMARRAGE
// ========================================

if (require.main === module) {
    showMenu();
}

// Export pour utilisation comme module
module.exports = {
    downloadFile,
    downloadAll,
    backupFile,
    copyLocalFile,
    autoUpdate,
    watchFiles,
    verifyIntegrity,
    restoreBackup,
    syncFiles
};
