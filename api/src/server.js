const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { Pool } = require('pg');
const PDFDocument = require('pdfkit');
const nodemailer = require('nodemailer');
const Docker = require('dockerode');
const docker = new Docker({ socketPath: '/var/run/docker.sock' });
const fs = require('fs-extra');
const path = require('path');
const { exec } = require('child_process');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret-for-dev';

const app = express();
app.set('trust proxy', true); // Essencial para Nginx Proxy
const port = process.env.PORT || 3001;
const frontendPort = process.env.HOST_PORT_FRONTEND || '3000';

// === SECURITY HEADERS (Helmet) ===
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", "data:", "blob:"],
            connectSrc: ["'self'"],
            fontSrc: ["'self'", "https://fonts.gstatic.com"],
        }
    },
    crossOriginEmbedderPolicy: false,
}));

// === CORS RESTRITIVO ===
const allowedOrigins = [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    `http://localhost:${frontendPort}`,
    `http://127.0.0.1:${frontendPort}`,
    process.env.FRONTEND_URL,
].filter(Boolean);

app.use(cors({
    origin: function (origin, callback) {
        // Permite requests sem origin (curl, mobile apps, server-to-server)
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) {
            return callback(null, true);
        }
        return callback(new Error('CORS: Origin não permitida'), false);
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
    allowedHeaders: ['Content-Type', 'x-api-key', 'Authorization'],
    credentials: true,
}));

// === RATE LIMITING ===
const generalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutos
    max: 2000,                 // Aumentado para suportar polling e atualizações do dashboard
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Try again in 15 minutes.' },
});

const exportLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, // 1 hora
    max: 5,                    // 5 exports por hora (resource-intensive)
    message: { error: 'Export limit reached. Try again in 1 hour.' },
});

app.use(generalLimiter);

app.use(express.json({ limit: '50mb' })); // Aumentado para suportar upload grande de base64
app.use(express.urlencoded({ limit: '50mb', extended: true }));
// === SERVIR ARQUIVOS ESTÁTICOS (GALERIA E LOGO) ===
app.use('/bot_assets', express.static('/app/bot_assets'));


const pool = new Pool({
    user: process.env.DB_USER || 'whatabotz',
    host: process.env.DB_HOST || 'localhost',
    database: process.env.DB_NAME || 'whatabotz_data',
    password: process.env.DB_PASSWORD || 'WBotz#Secure!2026',
    port: process.env.DB_PORT || 5432,
});

async function ensureLegacyTables() {
    await pool.query(`
        CREATE TABLE IF NOT EXISTS requests (
            id SERIAL PRIMARY KEY,
            lead_id VARCHAR(50) NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
            tipo_fluxo VARCHAR(50),
            protocolo VARCHAR(20),
            detalhes JSONB DEFAULT '{}'::jsonb,
            historico_resumo JSONB DEFAULT '[]'::jsonb,
            status VARCHAR(30) DEFAULT 'novo',
            criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    `);

    await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_requests_lead_id
            ON requests(lead_id, criado_em DESC);
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS export_recipients (
            id SERIAL PRIMARY KEY,
            email VARCHAR(100) NOT NULL UNIQUE,
            criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    `);

    // Feedback Loop (Fallbacks)
    await pool.query(`
        CREATE TABLE IF NOT EXISTS fallback_logs (
            id SERIAL PRIMARY KEY,
            phone_id VARCHAR(50) NOT NULL,
            nome VARCHAR(100),
            message TEXT NOT NULL,
            intent_guess VARCHAR(50),
            nivel INT DEFAULT 1,
            context JSONB DEFAULT '{}'::jsonb,
            resolved BOOLEAN DEFAULT false,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    `);

    // AI Suggestions
    await pool.query(`
        CREATE TABLE IF NOT EXISTS ai_suggestions (
            id SERIAL PRIMARY KEY,
            fallback_ids INT[] NOT NULL,
            suggestion_type VARCHAR(20) DEFAULT 'keyword',
            target_intent VARCHAR(50),
            suggestion TEXT,
            payload JSONB DEFAULT '{}'::jsonb,
            confidence NUMERIC(4,3) DEFAULT 0.0,
            approved BOOLEAN DEFAULT false,
            applied BOOLEAN DEFAULT false,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    `);

    // Gestão Unidade: Profissionais e Serviços
    await pool.query(`
        CREATE TABLE IF NOT EXISTS professionals (
            id            VARCHAR(50) PRIMARY KEY,
            name          VARCHAR(100) NOT NULL,
            role          VARCHAR(50) DEFAULT 'barbeiro',
            specialties   JSONB NOT NULL DEFAULT '[]'::jsonb,
            working_hours JSONB NOT NULL DEFAULT '{}'::jsonb,
            active        BOOLEAN DEFAULT true,
            metadata      JSONB NOT NULL DEFAULT '{}'::jsonb,
            created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS services (
            id            SERIAL PRIMARY KEY,
            name          VARCHAR(100) NOT NULL,
            description   TEXT,
            price         NUMERIC(10,2) DEFAULT 0.0,
            duration_min  INT DEFAULT 30,
            category      VARCHAR(50) DEFAULT 'serviço',
            active        BOOLEAN DEFAULT true,
            metadata      JSONB NOT NULL DEFAULT '{}'::jsonb,
            created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS products (
            id            SERIAL PRIMARY KEY,
            name          VARCHAR(100) NOT NULL,
            description   TEXT,
            price         NUMERIC(10,2) DEFAULT 0.0,
            stock         INT DEFAULT 0,
            show_in_bot   BOOLEAN DEFAULT false,
            active        BOOLEAN DEFAULT true,
            metadata      JSONB NOT NULL DEFAULT '{}'::jsonb,
            created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    `);

    // Gestão Agenda: Appointments (Garante colunas financeiras)
    await pool.query(`
        CREATE TABLE IF NOT EXISTS appointments (
            id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            phone_id          VARCHAR(50) NOT NULL,
            customer_name     VARCHAR(100),
            customer_phone    VARCHAR(20),
            customer_email    VARCHAR(100),
            service_id        VARCHAR(50) NOT NULL,
            service_name      VARCHAR(100) NOT NULL,
            professional_id   VARCHAR(50) REFERENCES professionals(id) ON DELETE SET NULL,
            professional_name VARCHAR(100),
            appointment_date  DATE NOT NULL,
            appointment_time  TIME NOT NULL,
            end_time          TIME NOT NULL,
            duration_min      INT NOT NULL,
            status            VARCHAR(20) NOT NULL DEFAULT 'scheduled',
            source            VARCHAR(30) NOT NULL DEFAULT 'whatsapp',
            notes             JSONB NOT NULL DEFAULT '{}'::jsonb,
            price             NUMERIC(10,2) DEFAULT 0.0,
            items             JSONB NOT NULL DEFAULT '[]'::jsonb,
            total_price       NUMERIC(10,2) DEFAULT 0.0,
            created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    `);

    // Garante que colunas financeiras existam se a tabela já foi criada anteriormente
    const columnsToAdd = [
        { name: 'price', type: 'NUMERIC(10,2) DEFAULT 0.0' },
        { name: 'items', type: "JSONB NOT NULL DEFAULT '[]'::jsonb" },
        { name: 'total_price', type: 'NUMERIC(10,2) DEFAULT 0.0' }
    ];

    for (const col of columnsToAdd) {
        await pool.query(`
            DO $$ 
            BEGIN 
                IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='appointments' AND column_name='${col.name}') THEN
                    ALTER TABLE appointments ADD COLUMN ${col.name} ${col.type};
                END IF;
            END $$;
        `);
    }

    // Garante colunas na tabela products
    const productColumns = [
        { name: 'selling_price', type: 'NUMERIC(10,2) DEFAULT 0.0' },
        { name: 'stock_quantity', type: 'INT DEFAULT 0' },
        { name: 'active', type: 'BOOLEAN DEFAULT true' },
        { name: 'metadata', type: "JSONB NOT NULL DEFAULT '{}'::jsonb" }
    ];

    for (const col of productColumns) {
        await pool.query(`
            DO $$ 
            BEGIN 
                IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='products' AND column_name='${col.name}') THEN
                    ALTER TABLE products ADD COLUMN ${col.name} ${col.type};
                END IF;
            END $$;
        `);
    }

    // Migração automática de dados legados (settings JSON -> Tabelas Dedicadas)
    try {
        const profsRes = await pool.query('SELECT COUNT(*) FROM professionals');
        if (parseInt(profsRes.rows[0].count) === 0) {
            console.log('🔄 Migrando profissionais do settings JSON para tabela dedicada...');
            const staffData = await pool.query("SELECT value FROM settings WHERE category='company' AND key='staff'");
            if (staffData.rows.length > 0 && Array.isArray(staffData.rows[0].value)) {
                for (const p of staffData.rows[0].value) {
                    await pool.query(
                        'INSERT INTO professionals (id, name, role, specialties, active) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
                        [p.id, p.nome, p.cargo || 'barbeiro', JSON.stringify(p.especialidades || []), p.ativo !== false]
                    );
                }
            }
        }

        const servsRes = await pool.query('SELECT COUNT(*) FROM services');
        if (parseInt(servsRes.rows[0].count) === 0) {
            console.log('🔄 Migrando serviços do settings JSON para tabela dedicada...');
            const servsData = await pool.query("SELECT value FROM settings WHERE category='services' AND key='lista'");
            if (servsData.rows.length > 0 && Array.isArray(servsData.rows[0].value)) {
                for (const s of servsData.rows[0].value) {
                    await pool.query(
                        'INSERT INTO services (name, description, price, duration_min, active) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
                        [s.nome, s.descricao || '', s.valor || 0, s.duracao_min || 30, s.ativo !== false]
                    );
                }
            }
        }
    // Triggers para updated_at automático
    await pool.query(`
        CREATE OR REPLACE FUNCTION set_updated_at() RETURNS TRIGGER AS $$
        BEGIN
            NEW.updated_at = CURRENT_TIMESTAMP;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
    `);

    const tables = ['professionals', 'services', 'appointments', 'products'];
    for (const table of tables) {
        await pool.query(`
            DO $$
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_${table}_updated_at') THEN
                    CREATE TRIGGER trg_${table}_updated_at
                    BEFORE UPDATE ON ${table}
                    FOR EACH ROW
                    EXECUTE FUNCTION set_updated_at();
                END IF;
            END $$;
        `);
    }
  } catch (err) {
    console.error('[DATABASE MIGRATION ERROR]', err.message);
  }
}

async function getComposeContainer(serviceName) {
    const projectName = process.env.PROJECT_NAME;
    const containers = await docker.listContainers({ all: true });
    const candidates = containers.filter(
        (container) => container.Labels?.['com.docker.compose.service'] === serviceName
    );

    const selected =
        candidates.find(
            (container) => !projectName || container.Labels?.['com.docker.compose.project'] === projectName
        ) || candidates[0];

    if (!selected) {
        const error = new Error(`Container for service "${serviceName}" not found`);
        error.statusCode = 404;
        throw error;
    }

    return docker.getContainer(selected.Id);
}

// === INPUT VALIDATION HELPERS ===
const VALID_CATEGORIES = ['company', 'menu', 'services', 'intents', 'flows', 'triggers', 'messages', 'ai'];
const VALID_KEY_PATTERN = /^[a-zA-Z0-9_\-\.]{1,100}$/;

function validateCategory(category) {
    return VALID_CATEGORIES.includes(category);
}

function validateKey(key) {
    return VALID_KEY_PATTERN.test(key);
}

function validateId(id) {
    return /^\d+$/.test(id);
}

function validateTableName(tableName) {
    return /^[a-z0-9_]{1,64}$/.test(tableName);
}

// === MIDDLEWARE DE SEGURANÇA ===
const authMiddleware = (req, res, next) => {
    if (req.path === '/health') return next();

    // 1. Chave de API (Para o Bot e Scripts Internos)
    const apiKey = req.headers['x-api-key'] || req.query.api_key;
    if (apiKey && apiKey === process.env.ADMIN_API_KEY) {
        return next();
    }

    // 2. Autenticação por Token JWT (Para Usuários do Dashboard)
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;

    if (token) {
        try {
            const decoded = jwt.verify(token, JWT_SECRET);
            req.user = decoded; 
            return next();
        } catch (err) {
            return res.status(403).json({ error: 'Sessão inválida ou expirada. Faça login novamente.' });
        }
    }

    // Fallback: Acesso Negado
    console.warn(`[SECURITY] Acesso negado de IP: ${req.ip} para ${req.path}`);
    return res.status(401).json({ error: 'Acesso não autorizado. Chave de API ou Token ausentes.' });
};

const NotificationService = require('./services/NotificationService');

// === ROTAS PÚBLICAS (SEM AUTH) ===
app.post('/api/auth/login', async (req, res) => {
    const { login, password } = req.body;
    if (!login || !password) return res.status(400).json({ error: 'Usuário e senha são obrigatórios.' });

    try {
        // Busca por e-mail ou nome (apenas Superadmins e Managers podem logar)
        const result = await pool.query(
            'SELECT * FROM users WHERE (email = $1 OR name = $1) AND active = true AND role != $2',
            [login, 'professional']
        );

        if (result.rowCount === 0) {
            return res.status(401).json({ error: 'Usuário não encontrado ou sem permissão de acesso.' });
        }

        const user = result.rows[0];
        const isMatch = await bcrypt.compare(password, user.password_hash);
        
        if (!isMatch) {
            return res.status(401).json({ error: 'Senha incorreta.' });
        }

        // Gera o token com dados básicos
        const token = jwt.sign(
            { id: user.id, email: user.email, name: user.name, role: user.role },
            JWT_SECRET,
            { expiresIn: '24h' }
        );

        res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Erro interno ao realizar login.' });
    }
});

app.use(authMiddleware);

// === ROTAS PROTEGIDAS (COM AUTH) ===
app.get('/api/auth/me', (req, res) => {
    // Retorna os dados do usuário extraídos do token pelo middleware
    res.json(req.user);
});

// === ROTAS DE EVENTOS EM TEMPO REAL (SSE) ===
// Endpoint para o Frontend ouvir eventos
app.get('/api/events/stream', (req, res) => {
    NotificationService.addClient(req, res);
});

// Endpoint INTERNO para o Bot notificar o Dashboard
app.post('/api/internal/notify', async (req, res) => {
    const { type, data } = req.body;
    if (!type) return res.status(400).json({ error: 'Type is required' });
    
    NotificationService.broadcast({ type, data, timestamp: new Date() });
    res.json({ success: true });
});

// === ROUTES FOR LEADS (COM FILTROS E PAGINAÇÃO) ===
app.get('/api/leads', async (req, res) => {
    try {
        const { name, startDate, endDate } = req.query;
        const page = Math.max(1, parseInt(req.query.page) || 1);
        let limit = req.query.limit === 'all' ? 1000 : Math.min(100, Math.max(1, parseInt(req.query.limit) || 50));
        const offset = (page - 1) * limit;

        let query = 'WHERE oculto = false';
        const params = [];

        if (name) {
            params.push(`%${name}%`);
            query += ` AND nome ILIKE $${params.length}`;
        }

        if (startDate && endDate) {
            params.push(`${startDate} 00:00:00`);
            query += ` AND salvo_em >= $${params.length}`;
            params.push(`${endDate} 23:59:59`);
            query += ` AND salvo_em <= $${params.length}`;
        }

        // Busca total para paginação com filtros aplicados
        const countResult = await pool.query(`SELECT COUNT(*) FROM leads ${query}`, params);
        const total = parseInt(countResult.rows[0].count);

        // Busca paginada com JOIN para obter os pedidos (requests) de cada lead
        const mainQuery = `
            SELECT 
                l.*, 
                COALESCE(jsonb_agg(
                    jsonb_build_object(
                        'id', r.id, 
                        'tipo_fluxo', r.tipo_fluxo, 
                        'protocolo', r.protocolo, 
                        'detalhes', r.detalhes, 
                        'historico_resumo', r.historico_resumo,
                        'criado_em', r.criado_em,
                        'status', r.status
                    ) ORDER BY r.criado_em DESC
                ) FILTER (WHERE r.id IS NOT NULL), '[]') as requests
            FROM leads l
            LEFT JOIN requests r ON l.id = r.lead_id
            ${query}
            GROUP BY l.id
            ORDER BY l.salvo_em DESC 
            LIMIT $${params.length + 1} OFFSET $${params.length + 2}
        `;

        const result = await pool.query(mainQuery, [...params, limit, offset]);

        res.json({
            data: result.rows,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            }
        });
    } catch (err) {
        console.error('[DATABASE ERROR]', err.message);
        res.status(500).json({ error: 'Failed to fetch leads' });
    }
});

app.patch('/api/leads/:id/hide', async (req, res) => {
    try {
        await pool.query('UPDATE leads SET oculto = true WHERE id = $1', [req.params.id]);
        res.json({ success: true, message: 'Lead hidden' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to hide lead' });
    }
});

// === ROUTES FOR APPOINTMENTS ===
app.get('/api/appointments', async (req, res) => {
    try {
        const { status, professional_id, startDate, endDate } = req.query;
        const page = Math.max(1, parseInt(req.query.page) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 50));
        const offset = (page - 1) * limit;

        let query = 'WHERE 1=1';
        const params = [];

        if (status) {
            params.push(status);
            query += ` AND a.status = $${params.length}`;
        }

        if (professional_id) {
            params.push(professional_id);
            query += ` AND a.professional_id = $${params.length}`;
        }

        if (startDate && endDate) {
            params.push(startDate);
            query += ` AND a.appointment_date >= $${params.length}`;
            params.push(endDate);
            query += ` AND a.appointment_date <= $${params.length}`;
        }

        const countQuery = `SELECT COUNT(*) FROM appointments a ${query}`;
        const countResult = await pool.query(countQuery, params);
        const total = parseInt(countResult.rows[0].count);

        const mainQuery = `
            SELECT 
                a.*,
                p.name as professional_name
            FROM appointments a
            LEFT JOIN professionals p ON a.professional_id = p.id
            ${query}
            ORDER BY a.appointment_date DESC, a.appointment_time DESC
            LIMIT $${params.length + 1} OFFSET $${params.length + 2}
        `;

        const result = await pool.query(mainQuery, [...params, limit, offset]);

        res.json({
            data: result.rows,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            }
        });
    } catch (err) {
        console.error('[DATABASE ERROR]', err.message);
        res.status(500).json({ error: 'Failed to fetch appointments' });
    }
});

app.patch('/api/appointments/:id/status', async (req, res) => {
    const { id } = req.params;
    const { status } = req.body;

    const VALID_STATUSES = ['scheduled', 'confirmed', 'cancelled', 'completed', 'no_show'];
    if (!VALID_STATUSES.includes(status)) {
        return res.status(400).json({ error: 'Invalid status' });
    }

    try {
        // Ao concluir, garante que total_price reflita pelo menos o preço base do serviço
        let updateQuery = 'UPDATE appointments SET status = $1, updated_at = CURRENT_TIMESTAMP';
        if (status === 'completed') {
            updateQuery += ', total_price = CASE WHEN (total_price IS NULL OR total_price = 0) THEN COALESCE(price, 0) ELSE total_price END';
        }
        updateQuery += ' WHERE id = $2 RETURNING *';

        const result = await pool.query(updateQuery, [status, id]);

        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Appointment not found' });
        }

        res.json(result.rows[0]);
    } catch (err) {
        console.error('[DATABASE ERROR]', err.message);
        res.status(500).json({ error: 'Failed to update appointment status' });
    }
});

app.post('/api/appointments/:id/items', async (req, res) => {
    const { id } = req.params;
    const { name, price } = req.body;

    if (!name || price === undefined) {
        return res.status(400).json({ error: 'Name and price are required' });
    }

    try {
        // 1. Busca o agendamento atual
        const appRes = await pool.query('SELECT items, price FROM appointments WHERE id = $1', [id]);
        if (appRes.rowCount === 0) return res.status(404).json({ error: 'Appointment not found' });

        const currentItems = Array.isArray(appRes.rows[0].items) ? appRes.rows[0].items : [];
        const basePrice = parseFloat(appRes.rows[0].price || 0);

        // 2. Adiciona o novo item
        const newItem = { name, price: parseFloat(price), added_at: new Date().toISOString() };
        const updatedItems = [...currentItems, newItem];

        // 3. Calcula o novo total
        const extrasTotal = updatedItems.reduce((acc, item) => acc + (parseFloat(item.price) || 0), 0);
        const newTotalPrice = Math.max(0, basePrice + extrasTotal);

        // 4. Salva de volta
        const updateRes = await pool.query(
            'UPDATE appointments SET items = $1, total_price = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3 RETURNING *',
            [JSON.stringify(updatedItems), newTotalPrice, id]
        );

        res.json(updateRes.rows[0]);
    } catch (err) {
        console.error('[DATABASE ERROR]', err.message);
        res.status(500).json({ error: 'Failed to add item to ticket' });
    }
});

app.get('/api/finance/stats', async (req, res) => {
    try {
        const { startDate, endDate, professional_id } = req.query;
        let query = "WHERE status IN ('confirmed', 'completed')";
        const params = [];

        if (startDate && endDate) {
            params.push(startDate);
            query += ` AND appointment_date >= $${params.length}`;
            params.push(endDate);
            query += ` AND appointment_date <= $${params.length}`;
        }

        if (professional_id) {
            params.push(professional_id);
            query += ` AND professional_id = $${params.length}`;
        }

        const statsQuery = `
            SELECT 
                COUNT(*) as total_atendimentos,
                COALESCE(SUM(COALESCE(NULLIF(total_price, 0), price, 0)), 0) as faturamento_total,
                COALESCE(AVG(COALESCE(NULLIF(total_price, 0), price, 0)), 0) as ticket_medio,
                professional_id,
                MAX(professional_name) as professional_name
            FROM appointments
            ${query}
            GROUP BY professional_id
        `;

        const result = await pool.query(statsQuery, params);
        
        // Também pegamos o total geral para o período
        const totalQuery = `
            SELECT 
                COUNT(*) as total_atendimentos,
                COALESCE(SUM(COALESCE(NULLIF(total_price, 0), price, 0)), 0) as faturamento_total
            FROM appointments
            ${query}
        `;
        const totalResult = await pool.query(totalQuery, params);

        res.json({
            by_professional: result.rows,
            summary: totalResult.rows[0]
        });
    } catch (err) {
        console.error('[DATABASE ERROR]', err.message);
        res.status(500).json({ error: 'Failed to fetch financial stats' });
    }
});

// === ROUTES FOR USERS (AUTH) ===
app.get('/api/users', async (req, res) => {
    try {
        const result = await pool.query('SELECT id, name, email, role, active, company_id, professional_id, cargo, created_at FROM users ORDER BY name ASC');
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch users' });
    }
});

app.post('/api/users', async (req, res) => {
    const { name, email, password, role, company_id, professional_id, cargo } = req.body;
    
    // Se não for profissional, senha é obrigatória. 
    // Se for profissional, autorizamos sem senha (será gerada uma aleatória interna).
    if (!name || (!password && role !== 'professional') || !role || !cargo) {
        return res.status(400).json({ error: 'Name, role and cargo are required. Password is required for non-professionals.' });
    }
    
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        
        // Gerar hash da senha (ou senha aleatória inalcançável para profissionais sem senha)
        const passwordToHash = password || crypto.randomBytes(32).toString('hex');
        const password_hash = await bcrypt.hash(passwordToHash, 10);

        let final_professional_id = professional_id || null;
        let final_company_id = company_id || null;

        // Se não for profissional, não deve ter professional_id vinculado
        if (role !== 'professional') {
            final_professional_id = null;
        }

        // Garantir que exista um company_id (unidade padrão)
        if (!final_company_id) {
            const companyRes = await client.query('SELECT id FROM companies LIMIT 1');
            if (companyRes.rowCount > 0) final_company_id = companyRes.rows[0].id;
        }

        // Se for profissional e tiver cargo, mas não tiver ID de profissional vinculado, cria um novo
        if (role === 'professional' && cargo && !final_professional_id) {
            const slug = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, '_');
            const checkProf = await client.query('SELECT id FROM professionals WHERE id = $1', [slug]);
            final_professional_id = checkProf.rowCount > 0 ? `${slug}_${Date.now()}` : slug;

            await client.query(
                `INSERT INTO professionals (id, name, role, active, company_id, specialties, working_hours) 
                 VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                [final_professional_id, name, cargo, true, final_company_id, '[]', JSON.stringify({
                    seg: ["09:00-12:00", "13:00-19:00"], ter: ["09:00-12:00", "13:00-19:00"],
                    qua: ["09:00-12:00", "13:00-19:00"], qui: ["09:00-12:00", "13:00-19:00"],
                    sex: ["09:00-12:00", "13:00-20:00"], sab: ["09:00-12:00", "13:00-18:00"], dom: []
                })]
            );
        }

        const result = await client.query(
            'INSERT INTO users (name, email, password_hash, role, company_id, professional_id, cargo) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, name, email, role, cargo',
            [name, email || null, password_hash, role || 'manager', final_company_id, final_professional_id, cargo]
        );

        await client.query('COMMIT');
        res.status(201).json(result.rows[0]);
    } catch (err) {
        await client.query('ROLLBACK');
        if (err.code === '23505') return res.status(400).json({ error: 'Email already exists' });
        console.error(err);
        res.status(500).json({ error: 'Failed to create user' });
    } finally {
        client.release();
    }
});

app.put('/api/users/:id', async (req, res) => {
    const { name, email, role, active, professional_id, cargo } = req.body;
    try {
        const result = await pool.query(
            'UPDATE users SET name = $1, email = $2, role = $3, active = $4, professional_id = $5, cargo = $6, updated_at = CURRENT_TIMESTAMP WHERE id = $7 RETURNING id, name, email, role, active, cargo, professional_id',
            [name, email || null, role, active, professional_id || null, cargo, req.params.id]
        );
        if (result.rowCount === 0) return res.status(404).json({ error: 'User not found' });

        // Sincroniza os dados principais com o profissional vinculado
        if (professional_id) {
            await pool.query(
                'UPDATE professionals SET name = $1, role = $2, active = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $4',
                [name, cargo || 'barbeiro', active, professional_id]
            );
        }

        res.json(result.rows[0]);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to update user' });
    }
});

app.patch('/api/users/:id/password', async (req, res) => {
    const { password } = req.body;
    const targetUserId = req.params.id;
    const requester = req.user; // Definido pelo authMiddleware

    if (!password) return res.status(400).json({ error: 'A nova senha é obrigatória.' });

    try {
        // 1. Busca dados do alvo para verificar a role
        const targetResult = await pool.query('SELECT id, name, role FROM users WHERE id = $1', [targetUserId]);
        if (targetResult.rowCount === 0) return res.status(404).json({ error: 'Usuário alvo não encontrado.' });
        
        const targetUser = targetResult.rows[0];

        // 2. Validação de Hierarquia
        let canChange = false;

        // Se o requisitante for Superadmin, pode tudo
        if (requester.role === 'superadmin') {
            canChange = true;
        } 
        // Se for Manager, pode mudar outros managers e profissionais
        else if (requester.role === 'manager' && (targetUser.role === 'professional' || targetUser.role === 'manager')) {
            canChange = true;
        }

        if (!canChange) {
            return res.status(403).json({ 
                error: `Ops! Você (${requester.role}) não tem permissão para alterar a senha de um ${targetUser.role}.` 
            });
        }

        // 3. Executa a alteração
        const password_hash = await bcrypt.hash(password, 10);
        await pool.query(
            'UPDATE users SET password_hash = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
            [password_hash, targetUserId]
        );

        res.json({ success: true, message: 'Senha atualizada com sucesso!' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Erro ao processar alteração de senha.' });
    }
});

app.delete('/api/users/:id', async (req, res) => {
    const { id } = req.params;
    try {
        // Verificar se o usuário existe e qual seu papel
        const userRes = await pool.query('SELECT role, professional_id FROM users WHERE id = $1', [id]);
        if (userRes.rowCount === 0) return res.status(404).json({ error: 'User not found' });
        
        const userRole = userRes.rows[0].role;
        const professionalId = userRes.rows[0].professional_id;

        // Se for superadmin, verificar se existem outros
        if (userRole === 'superadmin') {
            const countRes = await pool.query('SELECT COUNT(*) FROM users WHERE role = $1', ['superadmin']);
            if (parseInt(countRes.rows[0].count) <= 1) {
                return res.status(403).json({ error: 'Não é possível remover o último Superadmin ativo do sistema.' });
            }
        }

        await pool.query('DELETE FROM users WHERE id = $1', [id]);
        
        // Excluir também a ficha do profissional órfão
        if (professionalId) {
            await pool.query('DELETE FROM professionals WHERE id = $1', [professionalId]);
        }

        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to delete user' });
    }
});

// === ROUTES FOR PROFESSIONALS ===
app.get('/api/professionals', async (req, res) => {
    try {
        const result = await pool.query('SELECT p.* FROM professionals p INNER JOIN users u ON u.professional_id = p.id WHERE u.active = true ORDER BY p.name ASC');
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch professionals' });
    }
});

app.post('/api/professionals', async (req, res) => {
    const { id, name, role, specialties, active, working_hours, metadata } = req.body;
    if (!id || !name) return res.status(400).json({ error: 'ID and Name are required' });
    try {
        const result = await pool.query(
            'INSERT INTO professionals (id, name, role, specialties, active, working_hours, metadata) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *',
            [id, name, role || 'barbeiro', JSON.stringify(specialties || []), active !== false, JSON.stringify(working_hours || {}), JSON.stringify(metadata || {})]
        );
        res.status(201).json(result.rows[0]);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to create professional' });
    }
});

app.put('/api/professionals/:id', async (req, res) => {
    const { name, role, specialties, active, working_hours, metadata } = req.body;
    try {
        const result = await pool.query(
            'UPDATE professionals SET name = $1, role = $2, specialties = $3, active = $4, working_hours = $5, metadata = $6, updated_at = CURRENT_TIMESTAMP WHERE id = $7 RETURNING *',
            [name, role, JSON.stringify(specialties || []), active, JSON.stringify(working_hours || {}), JSON.stringify(metadata || {}), req.params.id]
        );
        if (result.rowCount === 0) return res.status(404).json({ error: 'Professional not found' });
        res.json(result.rows[0]);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to update professional' });
    }
});

app.delete('/api/professionals/:id', async (req, res) => {
    try {
        const result = await pool.query('DELETE FROM professionals WHERE id = $1', [req.params.id]);
        if (result.rowCount === 0) return res.status(404).json({ error: 'Professional not found' });
        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to delete professional' });
    }
});

// === ROUTES FOR SERVICES ===
app.get('/api/services', async (req, res) => {
    try {
        const { activeOnly } = req.query;
        let query = 'SELECT * FROM services';
        if (activeOnly === 'true') query += ' WHERE active = true';
        query += ' ORDER BY category ASC, name ASC';
        const result = await pool.query(query);
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch services' });
    }
});

app.post('/api/services', async (req, res) => {
    const { name, description, price, duration_min, category, active, metadata } = req.body;
    if (!name) return res.status(400).json({ error: 'Name is required' });
    try {
        const result = await pool.query(
            'INSERT INTO services (name, description, price, duration_min, category, active, metadata) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *',
            [name, description, price || 0, duration_min || 30, category || 'serviço', active !== false, JSON.stringify(metadata || {})]
        );
        res.status(201).json(result.rows[0]);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to create service' });
    }
});

app.put('/api/services/:id', async (req, res) => {
    const { name, description, price, duration_min, category, active, metadata } = req.body;
    try {
        const result = await pool.query(
            'UPDATE services SET name = $1, description = $2, price = $3, duration_min = $4, category = $5, active = $6, metadata = $7, updated_at = CURRENT_TIMESTAMP WHERE id = $8 RETURNING *',
            [name, description, price, duration_min, category, active, JSON.stringify(metadata || {}), req.params.id]
        );
        if (result.rowCount === 0) return res.status(404).json({ error: 'Service not found' });
        res.json(result.rows[0]);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to update service' });
    }
});

app.delete('/api/services/:id', async (req, res) => {
    try {
        const result = await pool.query('DELETE FROM services WHERE id = $1', [req.params.id]);
        if (result.rowCount === 0) return res.status(404).json({ error: 'Service not found' });
        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to delete service' });
    }
});

// === ROUTES FOR PRODUCTS ===
app.get('/api/products', async (req, res) => {
    try {
        const result = await pool.query('SELECT *, selling_price as price, stock_quantity as stock FROM products ORDER BY name ASC');
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch products.' });
    }
});

app.post('/api/products', async (req, res) => {
    const { name, description, selling_price, price, stock_quantity, stock, show_in_bot, active, metadata } = req.body;
    try {
        const finalPrice = selling_price !== undefined ? selling_price : (price || 0);
        const finalStock = stock_quantity !== undefined ? stock_quantity : (stock || 0);
        const result = await pool.query(
            'INSERT INTO products (name, description, selling_price, stock_quantity, show_in_bot, active, metadata) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *, selling_price as price, stock_quantity as stock',
            [name, description, finalPrice, finalStock, show_in_bot || false, active !== false, JSON.stringify(metadata || {})]
        );
        res.status(201).json(result.rows[0]);
    } catch (err) {
        res.status(500).json({ error: 'Failed to create product.' });
    }
});

app.put('/api/products/:id', async (req, res) => {
    const { id } = req.params;
    const { name, description, selling_price, price, stock_quantity, stock, show_in_bot, active, metadata } = req.body;
    try {
        const finalPrice = selling_price !== undefined ? selling_price : price;
        const finalStock = stock_quantity !== undefined ? stock_quantity : stock;
        const result = await pool.query(
            'UPDATE products SET name = $1, description = $2, selling_price = $3, stock_quantity = $4, show_in_bot = $5, active = $6, metadata = $7, updated_at = CURRENT_TIMESTAMP WHERE id = $8 RETURNING *, selling_price as price, stock_quantity as stock',
            [name, description, finalPrice, finalStock, show_in_bot, active, JSON.stringify(metadata), id]
        );
        if (result.rows.length === 0) return res.status(404).json({ error: 'Product not found.' });
        res.json(result.rows[0]);
    } catch (err) {
        res.status(500).json({ error: 'Failed to update product.' });
    }
});

app.delete('/api/products/:id', async (req, res) => {
    try {
        const result = await pool.query('DELETE FROM products WHERE id = $1', [req.params.id]);
        if (result.rowCount === 0) return res.status(404).json({ error: 'Product not found' });
        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to delete product' });
    }
});

app.delete('/api/leads/:id', async (req, res) => {
    try {
        const result = await pool.query('DELETE FROM leads WHERE id = $1', [req.params.id]);
        if (result.rowCount === 0) return res.status(404).json({ error: 'Lead not found' });
        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to delete lead' });
    }
});


// === ROUTES FOR METRICS (COM PAGINAÇÃO) ===
app.get('/api/metrics', async (req, res) => {
    try {
        const days = Math.min(90, Math.max(1, parseInt(req.query.days) || 30));
        const result = await pool.query(
            'SELECT * FROM metrics ORDER BY date DESC LIMIT $1',
            [days]
        );
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch metrics' });
    }
});

// === ROUTES FOR SETTINGS ===
app.get('/api/settings', async (req, res) => {
    try {
        const result = await pool.query('SELECT category, key, value FROM settings');
        const configs = {};
        
        result.rows.forEach(row => {
            if (!configs[row.category]) {
                configs[row.category] = {};
            }
            configs[row.category][row.key] = row.value;
        });
        
        res.json(configs);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch settings' });
    }
});

// Atualiza uma configuração específica (COM VALIDAÇÃO)
app.put('/api/settings/:category/:key', async (req, res) => {
    const { category, key } = req.params;
    let { value } = req.body;

    // Listagem de categorias permitidas para escrita via API
    const VALID_CATEGORIES = ['company', 'menu', 'services', 'intents', 'ai', 'triggers', 'messages', 'flows', 'gallery'];
    if (!VALID_CATEGORIES.includes(category)) {
        return res.status(400).json({ error: `Invalid category: ${category}.` });
    }

    try {
        // Suporte a upload de Logo customizada no Dashboard
        if (category === 'company' && (key === 'empresa' || key === 'principal') && value?.newLogoBase64) {
            const fileName = `logo_${Date.now()}.png`;
            const dir = '/app/bot_assets/logo';
            await fs.ensureDir(dir);
            const filePath = path.join(dir, fileName);
            
            const base64Data = value.newLogoBase64.replace(/^data:image\/\w+;base64,/, "");
            await fs.writeFile(filePath, base64Data, 'base64');
            
            value.dash_logo_url = `/bot_assets/logo/${fileName}`;

            delete value.newLogoBase64;
            console.log(`[LOGO UPLOAD] Logo salva com sucesso: ${value.dash_logo_url}`);
        }

        const query = `
            INSERT INTO settings (category, key, value)
            VALUES ($1, $2, $3)
            ON CONFLICT (category, key) DO UPDATE SET
                value = EXCLUDED.value,
                updated_at = CURRENT_TIMESTAMP
        `;
        await pool.query(query, [category, key, JSON.stringify(value)]);
        res.json({ success: true, message: 'Settings updated successfully', value });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to update settings' });
    }
});

// === GALLERY ENDPOINTS ===
// Listar cortes
app.get('/api/gallery/cortes', async (req, res) => {
    try {
        const result = await pool.query("SELECT value FROM settings WHERE category='gallery' AND key='cortes'");
        res.json(result.rows[0]?.value || []);
    } catch (err) {
        console.error('Error fetching gallery:', err);
        res.status(500).json({ error: 'Failed to fetch gallery.' });
    }
});

// Salvar/Editar galeria completa (inclui processamento de imagem base64)
app.post('/api/gallery/cortes', async (req, res) => {
    const { cortes } = req.body; 

    try {
        // Processa imagens base64 se houver
        const processedCortes = await Promise.all(cortes.map(async (corte) => {
            if (corte.newImageBase64) {
                const fileName = `corte_${Date.now()}_${Math.random().toString(36).substr(2, 5)}.jpg`;
                const dir = '/app/bot_assets/cortes';
                await fs.ensureDir(dir);
                const filePath = path.join(dir, fileName);
                
                // Remove header base64 (ex: data:image/jpeg;base64,)
                const base64Data = corte.newImageBase64.replace(/^data:image\/\w+;base64,/, "");
                await fs.writeFile(filePath, base64Data, 'base64');
                
                corte.imagem_url = `/bot_assets/cortes/${fileName}`;

                delete corte.newImageBase64;
            }
            return corte;
        }));

        await pool.query(
            "INSERT INTO settings (category, key, value) VALUES ('gallery', 'cortes', $1) ON CONFLICT (category, key) DO UPDATE SET value = $1",
            [JSON.stringify(processedCortes)]
        );
        res.json({ success: true, cortes: processedCortes });
    } catch (err) {
        console.error('Error saving gallery:', err);
        res.status(500).json({ error: 'Failed to save gallery.' });
    }
});

// === ROUTES FOR LICENSES (VOUCHERS) ===
const VOUCHERS_PATH = '/app/keygen/vouchers.json';

app.get('/api/vouchers', async (req, res) => {
    try {
        if (!await fs.pathExists(VOUCHERS_PATH)) {
            return res.json({});
        }
        const vouchers = await fs.readJson(VOUCHERS_PATH);
        res.json(vouchers);
    } catch (err) {
        console.error('[VOUCHER ERROR]', err);
        res.status(500).json({ error: 'Failed to fetch vouchers' });
    }
});

app.post('/api/vouchers/generate', async (req, res) => {
    const { count, days } = req.body;
    if (!count || !days) return res.status(400).json({ error: 'Count and Days are required' });

    try {
        let vouchers = {};
        if (await fs.pathExists(VOUCHERS_PATH)) {
            vouchers = await fs.readJson(VOUCHERS_PATH);
        }

        const prefix = days >= 365 ? 'WB365' : days >= 180 ? 'WB180' : 'WB30';
        const newKeys = [];

        for (let i = 0; i < count; i++) {
            const randomPart = crypto.randomBytes(4).toString('hex').toUpperCase();
            const key = `${prefix}-${randomPart}`;
            vouchers[key] = {
                dias: parseInt(days),
                usada: false,
                hwid: null,
                criado_em: new Date().toISOString()
            };
            newKeys.push(key);
        }

        await fs.writeJson(VOUCHERS_PATH, vouchers, { spaces: 2 });
        res.json({ success: true, count: newKeys.length, keys: newKeys });
    } catch (err) {
        console.error('[VOUCHER ERROR]', err);
        res.status(500).json({ error: 'Failed to generate vouchers' });
    }
});

app.delete('/api/vouchers/:key', async (req, res) => {
    const { key } = req.params;
    try {
        if (!await fs.pathExists(VOUCHERS_PATH)) return res.status(404).json({ error: 'No vouchers found' });
        const vouchers = await fs.readJson(VOUCHERS_PATH);
        if (!vouchers[key]) return res.status(404).json({ error: 'Voucher not found' });
        
        delete vouchers[key];
        await fs.writeJson(VOUCHERS_PATH, vouchers, { spaces: 2 });
        res.json({ success: true });
    } catch (err) {
        console.error('[VOUCHER ERROR]', err);
        res.status(500).json({ error: 'Failed to delete voucher' });
    }
});

// === ROUTES FOR BOT STATUS ===
app.get('/api/bot/status', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM bot_status WHERE id = 1');
        if (result.rows.length > 0) {
            res.json(result.rows[0]);
        } else {
            res.status(404).json({ error: 'Bot status not found' });
        }
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch bot status' });
    }
});

// === ROUTES FOR BOT CONTAINER CONTROL ===
app.get('/api/bot/container-status', async (req, res) => {
    try {
        const container = await getComposeContainer('bot');
        const data = await container.inspect();
        res.json({
            id: data.Id,
            name: data.Name,
            status: data.State.Status, // running, exited, paused, etc
            running: data.State.Running,
            startedAt: data.State.StartedAt,
            exitCode: data.State.ExitCode
        });
    } catch (err) {
        if (err.statusCode === 404) {
            return res.json({ status: 'not_found', running: false });
        }
        console.error('[DOCKER ERROR]', err.message);
        res.status(500).json({ error: 'Failed to fetch container status' });
    }
});

app.post('/api/bot/control', async (req, res) => {
    const { action } = req.body; // start, stop, restart
    
    if (!['start', 'stop', 'restart'].includes(action)) {
        return res.status(400).json({ error: 'Invalid action' });
    }

    try {
        const container = await getComposeContainer('bot');
        
        if (action === 'start') {
            await container.start();
        } else if (action === 'stop') {
            await container.stop();
        } else if (action === 'restart') {
            await container.restart();
        }

        console.log(`[DOCKER AUDIT] Action ${action} performed on bot service by IP: ${req.ip}`);
        res.json({ success: true, message: `Container ${action}ed successfully` });
    } catch (err) {
        console.error(`[DOCKER ERROR] Action ${action} failed:`, err.message);
        res.status(500).json({ error: `Failed to ${action} container: ${err.reason || err.message}` });
    }
});

// === ROUTES FOR SYSTEM CONTROL (MASTER CORE) ===
app.post('/api/system/control', async (req, res) => {
    const { action } = req.body; // wipe, export, restart_all
    
    if (!['wipe', 'wipe_users', 'export', 'restart_all'].includes(action)) {
        return res.status(400).json({ error: 'Invalid system action' });
    }

    try {
        const scriptPath = path.join(__dirname, '../host_project/util.sh');
        
        if (action === 'restart_all') {
            exec(`bash ${scriptPath} restart`, (error, stdout, stderr) => {
                if (error) return res.status(500).json({ error: stderr });
                res.json({ success: true, output: stdout });
            });
        } else if (action === 'wipe') {
             // Wipe utiliza psql no container db
             const dbContainer = await getComposeContainer('db');
             const exec = await dbContainer.exec({
                 Cmd: ['psql', '-U', process.env.DB_USER || 'whatabotz', '-d', process.env.DB_NAME || 'whatabotz_data', '-c', 'TRUNCATE TABLE leads, sessions, metrics, requests, fallback_logs, ai_suggestions RESTART IDENTITY CASCADE;'],
                 AttachStdout: true,
                 AttachStderr: true
             });
             const stream = await exec.start();
             await new Promise((resolve, reject) => {
                 stream.on('end', resolve);
                 stream.on('error', reject);
             });
             
             // Reinicia o bot após o wipe para limpar cache em memória
             const botContainer = await getComposeContainer('bot');
             await botContainer.restart();
             
             res.json({ success: true, message: 'Sistema zerado (Leads, Sessões, Métricas e Inteligência) e Bot reiniciado' });
        } else if (action === 'wipe_users') {
             // Limpa apenas Leads e Sessões (Preserva Métricas)
             console.log(`[SYSTEM AUDIT] USER DATA WIPE requested by IP: ${req.ip}`);
             const dbContainer = await getComposeContainer('db');
             const exec = await dbContainer.exec({
                 Cmd: ['psql', '-U', process.env.DB_USER || 'whatabotz', '-d', process.env.DB_NAME || 'whatabotz_data', '-c', 'TRUNCATE TABLE leads, sessions, requests, fallback_logs, ai_suggestions RESTART IDENTITY CASCADE;'],
                 AttachStdout: true,
                 AttachStderr: true
             });
             const stream = await exec.start();
             await new Promise((resolve, reject) => {
                stream.on('end', resolve);
                stream.on('error', reject);
             });
             
             // Reinicia o bot
             const botContainer = await getComposeContainer('bot');
             await botContainer.restart();
             
             res.json({ success: true, message: 'Dados de usuários (Leads, Sessões e Fallbacks) excluídos e Bot reiniciado' });
        } else if (action === 'export') {
            // Export é pesado, enviamos resposta de processamento iniciado
            exec(`bash ${scriptPath} export`, (error, stdout, stderr) => {
                if (error) console.error('[EXPORT ERROR]', stderr);
                console.log('[EXPORT OUTPUT]', stdout);
            });
            res.json({ success: true, message: 'Export process started. Check the root folder for the ZIP file soon.' });
        }
    } catch (err) {
        console.error('[SYSTEM ERROR]', err.message);
        res.status(500).json({ error: 'Failed to perform system action' });
    }
});

// === ROUTES FOR EXPORT RECIPIENTS ===

app.get('/api/export-recipients', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM export_recipients ORDER BY criado_em ASC');
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch recipients' });
    }
});

app.post('/api/export-recipients', async (req, res) => {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: 'Email is required' });

    // Validação de email no backend
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email) || email.length > 100) {
        return res.status(400).json({ error: 'Invalid email format' });
    }

    try {
        const result = await pool.query(
            'INSERT INTO export_recipients (email) VALUES ($1) ON CONFLICT (email) DO NOTHING RETURNING *',
            [email]
        );
        res.json(result.rows[0] || { message: 'Email already exists' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to add recipient' });
    }
});

app.delete('/api/export-recipients/:id', async (req, res) => {
    const { id } = req.params;
    
    // Validação do ID (deve ser numérico)
    if (!validateId(id)) {
        return res.status(400).json({ error: 'Invalid ID format' });
    }

    try {
        const result = await pool.query('DELETE FROM export_recipients WHERE id = $1 RETURNING id', [id]);
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Recipient not found' });
        }
        console.log(`[AUDIT] Recipient ${id} deleted by IP: ${req.ip}`);
        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to delete recipient' });
    }
});

// === PDF EXPORT & EMAIL (COM RATE LIMIT DEDICADO) ===
app.post('/api/leads/export-pdf', exportLimiter, async (req, res) => {
    try {
        const { startDate, endDate, name } = req.body;
        let query = 'WHERE oculto = false';
        const params = [];

        if (name) {
            params.push(`%${name}%`);
            query += ` AND nome ILIKE $${params.length}`;
        }

        if (startDate && endDate) {
            params.push(`${startDate} 00:00:00`);
            query += ` AND salvo_em >= $${params.length}`;
            params.push(`${endDate} 23:59:59`);
            query += ` AND salvo_em <= $${params.length}`;
        }
        query = `SELECT * FROM leads ${query} ORDER BY salvo_em DESC`;

        // 1. Buscar Leads
        const leadsRes = await pool.query(query, params);

        // 2. Gerar PDF Minimalista
        const doc = new PDFDocument({ margin: 50 });
        
        // Define Headers para download direto no navegador
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=leads_${new Date().toISOString().split('T')[0]}.pdf`);
        
        doc.pipe(res);

        // Cabeçalho PDF
        doc.fontSize(20).text('Relatório de Leads - Whatabotz', { align: 'center' });
        doc.moveDown();
        doc.fontSize(10).text(`Gerado em: ${new Date().toLocaleString('pt-BR')}`, { align: 'right' });
        doc.moveDown();
        doc.moveTo(50, doc.y).lineTo(550, doc.y).stroke();
        doc.moveDown();

        // Conteúdo
        leadsRes.rows.forEach((lead, index) => {
            doc.fontSize(12).fillColor('#333').text(`${index + 1}. ${lead.nome || 'Sem Nome'}`, { underline: true });
            doc.fontSize(10).fillColor('#666').text(`Telefone: ${lead.telefone || 'N/A'}`);
            doc.text(`E-mail: ${lead.email || 'N/A'}`);
            doc.text(`Protocolo: ${lead.protocolo}`);
            doc.text(`Fluxo: ${lead.tipo_fluxo}`);
            doc.text(`Data: ${new Date(lead.salvo_em).toLocaleString('pt-BR')}`);
            
            if (lead.detalhes && Object.keys(lead.detalhes).length > 0) {
                doc.text('Demanda:');
                Object.entries(lead.detalhes).forEach(([k, v]) => {
                    doc.text(`  - ${k}: ${v}`, { indent: 15 });
                });
            }
            doc.moveDown();
        });

        doc.end();
        console.log(`[AUDIT] PDF report generated (${leadsRes.rows.length} leads) by IP: ${req.ip}`);
    } catch (err) {
        console.error('Error generating PDF:', err);
        if (!res.headersSent) {
            res.status(500).json({ error: 'Failed to generate PDF.' });
        }
    }
});

// === CSV EXPORT ===
app.post('/api/leads/export-csv', exportLimiter, async (req, res) => {
    try {
        const { startDate, endDate, name } = req.body;
        let query = 'WHERE oculto = false';
        const params = [];

        if (name) {
            params.push(`%${name}%`);
            query += ` AND nome ILIKE $${params.length}`;
        }

        if (startDate && endDate) {
            params.push(`${startDate} 00:00:00`);
            query += ` AND salvo_em >= $${params.length}`;
            params.push(`${endDate} 23:59:59`);
            query += ` AND salvo_em <= $${params.length}`;
        }
        query = `SELECT * FROM leads ${query} ORDER BY salvo_em DESC`;

        const result = await pool.query(query, params);
        
        let csvContent = "Data,Nome,Contato,Email,Protocolo,Fluxo\n";
        result.rows.forEach(lead => {
            const data = new Date(lead.salvo_em).toLocaleString('pt-BR').replace(/,/g, '');
            const nome = lead.nome ? lead.nome.replace(/,/g, '') : 'N/A';
            const contato = lead.telefone || 'N/A';
            const email = lead.email || 'N/A';
            csvContent += `${data},${nome},${contato},${email},${lead.protocolo},${lead.tipo_fluxo}\n`;
        });

        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', `attachment; filename=leads_export_${new Date().toISOString().split('T')[0]}.csv`);
        res.send(csvContent);
        
        console.log(`[AUDIT] CSV report generated (${result.rows.length} leads) by IP: ${req.ip}`);
    } catch (err) {
        console.error('Error generating CSV:', err);
        res.status(500).json({ error: 'Failed to generate CSV.' });
    }
});

// === EXPORT VIA EMAIL ===
app.post('/api/leads/export-email', exportLimiter, async (req, res) => {
    try {
        const { startDate, endDate, name, recipients } = req.body;
        if (!recipients || !Array.isArray(recipients) || recipients.length === 0) {
            return res.status(400).json({ error: 'At least one recipient is required' });
        }

        // 1. Buscar dados
        let queryStr = 'WHERE oculto = false';
        const params = [];
        if (name) {
            params.push(`%${name}%`);
            queryStr += ` AND nome ILIKE $${params.length}`;
        }
        if (startDate && endDate) {
            params.push(`${startDate} 00:00:00`);
            queryStr += ` AND salvo_em >= $${params.length}`;
            params.push(`${endDate} 23:59:59`);
            queryStr += ` AND salvo_em <= $${params.length}`;
        }
        const leadsRes = await pool.query(`SELECT * FROM leads ${queryStr} ORDER BY salvo_em DESC`, params);
        
        // 2. Gerar PDF em buffer
        const doc = new PDFDocument({ margin: 50 });
        const buffers = [];
        doc.on('data', buffers.push.bind(buffers));
        
        const promise = new Promise((resolve) => {
            doc.on('end', () => {
                const pdfData = Buffer.concat(buffers);
                resolve(pdfData);
            });
        });

        doc.fontSize(20).text('Relatório de Leads - Whatabotz', { align: 'center' });
        doc.moveDown();
        doc.fontSize(10).text(`Gerado em: ${new Date().toLocaleString('pt-BR')}`, { align: 'right' });
        doc.moveDown();
        doc.moveTo(50, doc.y).lineTo(550, doc.y).stroke();
        doc.moveDown();

        leadsRes.rows.forEach((lead, index) => {
            doc.fontSize(12).fillColor('#333').text(`${index + 1}. ${lead.nome || 'Sem Nome'}`, { underline: true });
            doc.fontSize(10).fillColor('#666').text(`Telefone: ${lead.telefone || 'N/A'}`);
            doc.text(`E-mail: ${lead.email || 'N/A'}`);
            doc.text(`Protocolo: ${lead.protocolo}`);
            doc.text(`Fluxo: ${lead.tipo_fluxo}`);
            doc.text(`Data: ${new Date(lead.salvo_em).toLocaleString('pt-BR')}`);
            if (lead.detalhes && Object.keys(lead.detalhes).length > 0) {
                doc.text('Demanda:');
                Object.entries(lead.detalhes).forEach(([k, v]) => doc.text(`  - ${k}: ${v}`, { indent: 15 }));
            }
            doc.moveDown();
        });
        doc.end();

        const pdfBuffer = await promise;

        // 3. Configurar Transportador SMTP
        const transporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port: parseInt(process.env.SMTP_PORT),
            secure: process.env.SMTP_PORT === '465', // true para 465, false para outras
            auth: {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS,
            },
        });

        // 4. Enviar
        const mailOptions = {
            from: `"WhataBotz Reports" <${process.env.SMTP_USER}>`,
            to: recipients.join(', '),
            subject: `Relatório de Leads - ${new Date().toLocaleDateString('pt-BR')}`,
            text: `Olá,\n\nSegue em anexo o relatório de leads solicitado via Dashboard.\nFiltros aplicados: ${name ? `Nome: ${name}` : 'Sem filtro de nome'} | Período: ${startDate || 'Início'} até ${endDate || 'Fim'}.\n\nAtenciosamente,\nEquipe WhataBotz`,
            attachments: [
                {
                    filename: `leads_report_${new Date().toISOString().split('T')[0]}.pdf`,
                    content: pdfBuffer
                }
            ]
        };

        await transporter.sendMail(mailOptions);
        console.log(`[SMTP] Relatório enviado para ${recipients.join(', ')}`);
        res.json({ success: true, message: 'Relatório enviado com sucesso!' });

    } catch (err) {
        console.error('[SMTP ERROR]', err);
        res.status(500).json({ error: 'Erro ao enviar e-mail. Verifique as configurações SMTP.' });
    }
});

// === GENERIC DATABASE CRUD ROUTES ===
app.get('/api/db/tables', async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT table_name 
            FROM information_schema.tables 
            WHERE table_schema = 'public' 
            AND table_type = 'BASE TABLE'
            ORDER BY table_name;
        `);
        res.json(result.rows.map(row => row.table_name));
    } catch (err) {
        console.error('[DB EXPLORER ERROR]', err.message);
        res.status(500).json({ error: 'Failed to list tables' });
    }
});

app.get('/api/db/tables/:table/columns', async (req, res) => {
    const { table } = req.params;
    if (!validateTableName(table)) return res.status(400).json({ error: 'Invalid table name' });

    try {
        // Get columns and types
        const columnsResult = await pool.query(`
            SELECT column_name, data_type, is_nullable, column_default
            FROM information_schema.columns
            WHERE table_name = $1 AND table_schema = 'public'
            ORDER BY ordinal_position;
        `, [table]);

        // Identify primary key(s)
        const pkResult = await pool.query(`
            SELECT kcu.column_name
            FROM information_schema.table_constraints tco
            JOIN information_schema.key_column_usage kcu 
              ON kcu.constraint_name = tco.constraint_name
              AND kcu.table_schema = tco.table_schema
              AND kcu.table_name = tco.table_name
            WHERE tco.constraint_type = 'PRIMARY KEY' 
              AND tco.table_name = $1 
              AND tco.table_schema = 'public';
        `, [table]);

        res.json({
            columns: columnsResult.rows,
            primaryKeys: pkResult.rows.map(r => r.column_name)
        });
    } catch (err) {
        console.error('[DB EXPLORER ERROR]', err.message);
        res.status(500).json({ error: 'Failed to fetch table schema' });
    }
});

app.get('/api/db/tables/:table/rows', async (req, res) => {
    const { table } = req.params;
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const offset = (page - 1) * limit;

    if (!validateTableName(table)) return res.status(400).json({ error: 'Invalid table name' });

    try {
        const countRes = await pool.query(`SELECT COUNT(*) FROM "${table}"`);
        const total = parseInt(countRes.rows[0].count);

        const dataRes = await pool.query(`SELECT * FROM "${table}" LIMIT $1 OFFSET $2`, [limit, offset]);

        res.json({
            data: dataRes.rows,
            pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
        });
    } catch (err) {
        console.error('[DB EXPLORER ERROR]', err.message);
        res.status(500).json({ error: 'Failed to fetch table rows' });
    }
});

app.post('/api/db/tables/:table/rows', async (req, res) => {
    const { table } = req.params;
    const data = req.body;

    if (!validateTableName(table)) return res.status(400).json({ error: 'Invalid table name' });

    try {
        const keys = Object.keys(data);
        const values = Object.values(data);
        const placeholders = keys.map((_, i) => `$${i + 1}`).join(', ');
        const columns = keys.map(k => `"${k}"`).join(', ');

        const query = `INSERT INTO "${table}" (${columns}) VALUES (${placeholders}) RETURNING *`;
        const result = await pool.query(query, values);
        res.json(result.rows[0]);
    } catch (err) {
        console.error('[DB CRUD ERROR]', err.message);
        res.status(500).json({ error: 'Failed to create record: ' + err.message });
    }
});

app.put('/api/db/tables/:table/rows/:pk_col/:pk_val', async (req, res) => {
    const { table, pk_col, pk_val } = req.params;
    const data = req.body;

    if (!validateTableName(table) || !validateTableName(pk_col)) return res.status(400).json({ error: 'Invalid parameters' });

    try {
        const keys = Object.keys(data);
        const values = Object.values(data);
        const setClause = keys.map((k, i) => `"${k}" = $${i + 1}`).join(', ');

        const query = `UPDATE "${table}" SET ${setClause} WHERE "${pk_col}" = $${keys.length + 1} RETURNING *`;
        const result = await pool.query(query, [...values, pk_val]);
        
        if (result.rowCount === 0) return res.status(404).json({ error: 'Record not found' });
        res.json(result.rows[0]);
    } catch (err) {
        console.error('[DB CRUD ERROR]', err.message);
        res.status(500).json({ error: 'Failed to update record: ' + err.message });
    }
});

app.delete('/api/db/tables/:table/rows/:pk_col/:pk_val', async (req, res) => {
    const { table, pk_col, pk_val } = req.params;

    if (!validateTableName(table) || !validateTableName(pk_col)) return res.status(400).json({ error: 'Invalid parameters' });

    try {
        const query = `DELETE FROM "${table}" WHERE "${pk_col}" = $1 RETURNING *`;
        const result = await pool.query(query, [pk_val]);
        
        if (result.rowCount === 0) return res.status(404).json({ error: 'Record not found' });
        res.json({ success: true, deleted: result.rows[0] });
    } catch (err) {
        console.error('[DB CRUD ERROR]', err.message);
        res.status(500).json({ error: 'Failed to delete record: ' + err.message });
    }
});

// =====================================================
// INTELIGÊNCIA: FEEDBACK LOOP DE LINGUAGEM
// =====================================================

// GET /api/intelligence/fallbacks — lista fallbacks para análise
app.get('/api/intelligence/fallbacks', async (req, res) => {
    try {
        const resolved = req.query.resolved === 'true' ? true : false;
        const limit = Math.min(parseInt(req.query.limit) || 50, 200);
        const offset = parseInt(req.query.offset) || 0;

        const result = await pool.query(
            `SELECT id, phone_id, nome, message, intent_guess, nivel, context, resolved, created_at
             FROM fallback_logs
             WHERE resolved = $1
             ORDER BY created_at DESC
             LIMIT $2 OFFSET $3`,
            [resolved, limit, offset]
        );

        const counts = await pool.query(
            `SELECT
               COUNT(*) FILTER (WHERE resolved = false) AS pending,
               COUNT(*) FILTER (WHERE resolved = true)  AS resolved_count,
               (SELECT COUNT(*) FROM leads)             AS total_leads,
               COUNT(*)                                  AS total
             FROM fallback_logs`
        );

        res.json({
            fallbacks: result.rows,
            pagination: { limit, offset },
            counts: counts.rows[0]
        });
    } catch (err) {
        console.error('[Intelligence] Fallback list error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

// POST /api/intelligence/analyze — agrupa + chama IA + salva sugestões
app.post('/api/intelligence/analyze', async (req, res) => {
    try {
        const { fallback_ids, custom_context } = req.body;
        if (!Array.isArray(fallback_ids) || fallback_ids.length === 0) {
            return res.status(400).json({ error: 'fallback_ids must be a non-empty array' });
        }

        // 1. Busca as mensagens
        const placeholders = fallback_ids.map((_, i) => `$${i + 1}`).join(',');
        const fbResult = await pool.query(
            `SELECT id, message, intent_guess, context FROM fallback_logs WHERE id IN (${placeholders})`,
            fallback_ids
        );
        const fallbacks = fbResult.rows;

        // 2. Agrupamento simples por tokens em comum (40% threshold)
        const tokenize = str => str.toLowerCase().split(/\s+/).filter(t => t.length > 2);
        const groups = [];
        const assigned = new Set();

        for (const fb of fallbacks) {
            if (assigned.has(fb.id)) continue;
            const group = [fb];
            assigned.add(fb.id);
            const tokensA = tokenize(fb.message);

            for (const other of fallbacks) {
                if (assigned.has(other.id)) continue;
                const tokensB = tokenize(other.message);
                const common = tokensA.filter(t => tokensB.includes(t)).length;
                const similarity = common / Math.min(tokensA.length, tokensB.length);
                if (similarity >= 0.4) {
                    group.push(other);
                    assigned.add(other.id);
                }
            }
            groups.push(group);
        }

        // 3. Busca config da IA e Perfil de Negócio
        const aiCfgData = await pool.query(
            `SELECT category, key, value FROM settings WHERE (category='ai' AND key IN ('provider_config', 'business_prompt')) OR (category='company' AND key='empresa')`
        );
        const aiCfg = aiCfgData.rows.find(r => r.key === 'provider_config')?.value || {};
        const businessPrompt = aiCfgData.rows.find(r => r.key === 'business_prompt')?.value || 'Atendimento automatizado.';
        const empresa = aiCfgData.rows.find(r => r.key === 'empresa')?.value || {};

        const apiKey = aiCfg.apiKey;
        const apiUrl = aiCfg.apiUrl || 'https://openrouter.ai/api/v1/chat/completions';
        const model  = aiCfg.model  || 'meta-llama/llama-3.1-8b-instruct';

        if (!apiKey || apiKey.includes('YOUR_KEY')) {
            return res.status(400).json({ error: 'OpenRouter API key not configured in settings' });
        }

        // 4. Busca lista de intents existentes para dar contexto à IA
        const intentsResult = await pool.query(
            `SELECT key FROM settings WHERE category='intents'`
        );
        const existingIntents = intentsResult.rows.map(r => r.key).join(', ');

        // 5. Para cada grupo, chama a IA e salva sugestão
        const suggestions = [];

        for (const group of groups) {
            const msgs = group.map(fb => `- "${fb.message}" (intent_guess: ${fb.intent_guess || 'nenhuma'})`).join('\n');
            const prompt = `Você é um Analista de Inteligência para um Chatbot de WhatsApp.
SUA TAREFA: Avaliar se as mensagens abaixo devem ser ensinadas ao bot ou DESCARTADAS (off-topic).

PERFIL DO NEGÓCIO:
- Nome: ${empresa.nome || 'Empresa'}
- Segmento: ${empresa.segmento || 'Serviços'}
- Instruções Atuais: ${businessPrompt}

${custom_context ? `[CONTEXTO ADICIONAL DA ANÁLISE]:\n${custom_context}\n` : ''}

CATEGORIAS PARA "ignore":
- Assuntos completamente fora do segmento do negócio.
- Curiosidades inúteis, piadas ofensivas ou testes sem sentido ("asdasd").

REGRAS DE ANÁLISE:
1. Só use "keyword" ou "intent" se a mensagem for claramente um interesse nos serviços descritos no perfil do negócio.
2. Identifique quais os gatilhos (palavras-chave) que mais representam a intenção do usuário.
3. Se a mensagem for compatível com uma intenção existente (${existingIntents}), sugira usá-la.

MENSAGENS DO GRUPO PARA ANALISAR:
${msgs}

RESPOSTA OBRIGATÓRIA EM JSON VÁLIDO:
{
  "suggestion_type": "keyword" | "intent" | "ignore",
  "target_intent": "nome_da_intent_existente_ou_null",
  "suggestion": "Explique por que é relevante para este negócio específico ou por que deve ser ignorado.",
  "payload": { "gatilhos": ["palavra1", "palavra2"] },
  "confidence": 0.95
}`;

            try {
                const aiResp = await fetch(apiUrl, {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        model,
                        messages: [{ role: 'user', content: prompt }],
                        max_tokens: 400,
                        temperature: 0.1
                    })
                });

                const aiData = await aiResp.json();
                const rawContent = aiData.choices?.[0]?.message?.content || '';

                // Extrai JSON da resposta (pode vir com markdown)
                const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
                if (!jsonMatch) continue;

                const parsed = JSON.parse(jsonMatch[0]);
                const groupIds = group.map(fb => fb.id);

                const insertResult = await pool.query(
                    `INSERT INTO ai_suggestions
                       (fallback_ids, suggestion_type, target_intent, suggestion, payload, confidence)
                     VALUES ($1, $2, $3, $4, $5, $6)
                     RETURNING *`,
                    [
                        groupIds,
                        parsed.suggestion_type || 'keyword',
                        parsed.target_intent || null,
                        parsed.suggestion || '',
                        JSON.stringify(parsed.payload || {}),
                        parseFloat(parsed.confidence) || 0.0
                    ]
                );
                suggestions.push(insertResult.rows[0]);
            } catch (aiErr) {
                console.error('[Intelligence] AI call error:', aiErr.message);
            }
        }

        res.json({ suggestions_created: suggestions.length, suggestions });
    } catch (err) {
        console.error('[Intelligence] Analyze error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

// POST /api/intelligence/apply/:id — aplica sugestão aprovada nos gatilhos
app.post('/api/intelligence/apply/:id', async (req, res) => {
    try {
        const { id } = req.params;
        if (!validateId(id)) return res.status(400).json({ error: 'Invalid ID' });

        // 1. Busca a sugestão
        const suggResult = await pool.query(
            `SELECT * FROM ai_suggestions WHERE id = $1`, [id]
        );
        if (suggResult.rows.length === 0) return res.status(404).json({ error: 'Suggestion not found' });
        const sugg = suggResult.rows[0];

        if (sugg.applied) return res.status(409).json({ error: 'Already applied' });

        // 2. Se for keyword, aplica no settings/intents
        let applied_count = 0;
        if (sugg.suggestion_type === 'keyword' && sugg.target_intent && sugg.payload?.gatilhos) {
            const intentResult = await pool.query(
                `SELECT value FROM settings WHERE category='intents' AND key=$1`,
                [sugg.target_intent]
            );

            if (intentResult.rows.length > 0) {
                const intentData = intentResult.rows[0].value;
                const existingGatilhos = intentData.gatilhos || [];
                const newGatilhos = [...new Set([...existingGatilhos, ...sugg.payload.gatilhos])];
                intentData.gatilhos = newGatilhos;

                await pool.query(
                    `UPDATE settings SET value = $1, updated_at = NOW()
                     WHERE category='intents' AND key=$2`,
                    [JSON.stringify(intentData), sugg.target_intent]
                );
                applied_count = sugg.payload.gatilhos.length;
            }
        }

        // 3. Marca sugestão como aplicada
        await pool.query(
            `UPDATE ai_suggestions SET approved = true, applied = true WHERE id = $1`, [id]
        );

        // 4. Marca os fallbacks como resolvidos
        if (Array.isArray(sugg.fallback_ids) && sugg.fallback_ids.length > 0) {
            await pool.query(
                `UPDATE fallback_logs SET resolved = true WHERE id = ANY($1)`,
                [sugg.fallback_ids]
            );
        }

        res.json({
            success: true,
            intent: sugg.target_intent,
            new_triggers_added: applied_count,
            fallbacks_resolved: sugg.fallback_ids?.length || 0
        });
    } catch (err) {
        console.error('[Intelligence] Apply error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

// POST /api/intelligence/dismiss/:id — descarta sugestão sem aplicar
app.post('/api/intelligence/dismiss/:id', async (req, res) => {
    try {
        const { id } = req.params;
        if (!validateId(id)) return res.status(400).json({ error: 'Invalid ID' });
        await pool.query(`UPDATE ai_suggestions SET applied = false, approved = false WHERE id = $1`, [id]);
        // marca fallbacks como resolved para tirar da fila (foram descartados)
        const sugg = await pool.query(`SELECT fallback_ids FROM ai_suggestions WHERE id=$1`, [id]);
        if (sugg.rows[0]?.fallback_ids?.length) {
            await pool.query(`UPDATE fallback_logs SET resolved=true WHERE id=ANY($1)`, [sugg.rows[0].fallback_ids]);
        }
        await pool.query(`DELETE FROM ai_suggestions WHERE id=$1`, [id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /api/intelligence/suggestions — lista sugestões pendentes
app.get('/api/intelligence/suggestions', async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT * FROM ai_suggestions WHERE applied = false ORDER BY confidence DESC, created_at DESC`
        );
        res.json({ suggestions: result.rows });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// === HEALTH CHECK ===

app.get('/health', (req, res) => {
    res.json({ status: 'OK', message: 'API is running' });
});

// === ERROR HANDLER GLOBAL ===
app.use((err, req, res, next) => {
    if (err.message && err.message.includes('CORS')) {
        return res.status(403).json({ error: 'CORS: Origin not allowed' });
    }
    console.error('[UNHANDLED ERROR]', err);
    res.status(500).json({ error: 'Internal Server Error' });
});

ensureLegacyTables()
    .then(() => {
        app.listen(port, () => {
            console.log(`🚀 Whatabotz API running on http://localhost:${port}`);
            console.log(`🛡️ Security: Helmet, CORS restritivo, Rate Limiting ativados`);
        });
    })
    .catch((err) => {
        console.error('❌ Failed to initialize API schema:', err);
        process.exit(1);
    });
