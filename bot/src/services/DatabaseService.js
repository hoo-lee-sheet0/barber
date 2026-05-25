const { Pool } = require('pg');

class DatabaseService {
    constructor() {
        this.pool = new Pool({
            user: process.env.DB_USER || 'whatabotz',
            host: process.env.DB_HOST || 'db',
            database: process.env.DB_NAME || 'whatabotz_data',
            password: process.env.DB_PASSWORD || 'WBotz#Secure!2026',
            port: process.env.DB_PORT || 5432,
        });
    }

    async getSettings() {
        const result = await this.pool.query('SELECT category, key, value FROM settings');
        const configs = {};
        
        result.rows.forEach(row => {
            if (!configs[row.category]) {
                configs[row.category] = {};
            }
            configs[row.category][row.key] = row.value;
        });
        
        return configs;
    }

    async saveLead(lead) {
        const { nome, telefone, email, tipo_fluxo, protocolo, historico_resumo, ...detalhes } = lead;
        
        // Usamos o telefone como ID único do Lead (Perfil de Contato)
        const leadId = telefone;

        const leadQuery = `
            INSERT INTO leads (id, nome, telefone, email)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (id) DO UPDATE SET
                nome = EXCLUDED.nome,
                email = EXCLUDED.email,
                salvo_em = CURRENT_TIMESTAMP,
                oculto = false
        `;
        const leadValues = [leadId, nome, telefone, email];

        const requestQuery = `
            INSERT INTO requests (lead_id, tipo_fluxo, protocolo, detalhes, historico_resumo)
            VALUES ($1, $2, $3, $4, $5)
        `;
        const requestValues = [
            leadId, tipo_fluxo, protocolo, 
            JSON.stringify(detalhes || {}), 
            JSON.stringify(historico_resumo || [])
        ];

        try {
            await this.pool.query(leadQuery, leadValues);
            await this.pool.query(requestQuery, requestValues);
        } catch (error) {
            console.error('Erro ao salvar lead/request no DB:', error);
        }
    }

    async updateMetrics(metrics) {
        const today = new Date().toISOString().split('T')[0];
        const query = `
            INSERT INTO metrics (date, total_mensagens, respostas_corretas, fallbacks_acionados, fluxos_concluidos, comandos_globais, ia_requests, intencoes_nao_mapeadas)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            ON CONFLICT (date) DO UPDATE SET
                total_mensagens = metrics.total_mensagens + EXCLUDED.total_mensagens,
                respostas_corretas = metrics.respostas_corretas + EXCLUDED.respostas_corretas,
                fallbacks_acionados = metrics.fallbacks_acionados + EXCLUDED.fallbacks_acionados,
                fluxos_concluidos = metrics.fluxos_concluidos + EXCLUDED.fluxos_concluidos,
                comandos_globais = metrics.comandos_globais + EXCLUDED.comandos_globais,
                ia_requests = metrics.ia_requests + EXCLUDED.ia_requests,
                intencoes_nao_mapeadas = (SELECT jsonb_agg(DISTINCT elem) FROM jsonb_array_elements(metrics.intencoes_nao_mapeadas || EXCLUDED.intencoes_nao_mapeadas) elem),
                ultima_coleta = CURRENT_TIMESTAMP
        `;

        const values = [
            today,
            metrics.total_mensagens || 0,
            metrics.respostas_corretas || 0,
            metrics.fallbacks_acionados || 0,
            metrics.fluxos_concluidos || 0,
            metrics.comandos_globais || 0,
            metrics.ia_requests || 0,
            JSON.stringify(metrics.intencoes_nao_mapeadas || [])
        ];

        try {
            await this.pool.query(query, values);
        } catch (error) {
            console.error('Erro ao atualizar métricas no DB:', error);
        }
    }

    async saveSession(phone_id, estado) {
         const query = `
            INSERT INTO sessions (phone_id, nome, etapa, fluxo_atual, passo_atual, contexto, aguardando_validacao, contador_fallback, servico_selecionado, protocolo_atual)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            ON CONFLICT (phone_id) DO UPDATE SET
                nome = EXCLUDED.nome,
                etapa = EXCLUDED.etapa,
                fluxo_atual = EXCLUDED.fluxo_atual,
                passo_atual = EXCLUDED.passo_atual,
                contexto = EXCLUDED.contexto,
                aguardando_validacao = EXCLUDED.aguardando_validacao,
                contador_fallback = EXCLUDED.contador_fallback,
                servico_selecionado = EXCLUDED.servico_selecionado,
                protocolo_atual = EXCLUDED.protocolo_atual,
                updated_at = CURRENT_TIMESTAMP
         `;
         const values = [
             phone_id, estado.nome, estado.etapa, estado.fluxo_atual, estado.passo_atual,
             JSON.stringify(estado.contexto || {}), estado.aguardando_validacao, estado.contador_fallback,
             estado.servico_selecionado, estado.protocolo_atual
         ];
         try {
             await this.pool.query(query, values);
         } catch (error) {
             console.error('Erro ao salvar sessão no DB:', error);
         }
    }

    async getSession(phone_id) {
         try {
             const result = await this.pool.query('SELECT * FROM sessions WHERE phone_id = $1', [phone_id]);
             if (result.rows.length > 0) {
                 return result.rows[0];
             }
             return null;
         } catch (error) {
             console.error('Erro ao obter sessão do DB:', error);
             return null;
         }
    }
    
    // Método para migrar configs antigas para o DB caso ele esteja vazio
    async populateSettingsIfEmpty(oldConfigs) {
        const res = await this.pool.query('SELECT count(*) FROM settings');
        if (parseInt(res.rows[0].count) === 0) {
            console.log('🔄 DB settings vazio. Inserindo configs baseados em JSON...');
            for (const category in oldConfigs) {
                if(category === "company" || category === "menu" || category === "services" || category === "intents"){
                     // These categories have flat structure mostly, or specific format.
                     for (const key in oldConfigs[category]){
                         await this.pool.query('INSERT INTO settings (category, key, value) VALUES ($1, $2, $3)', [category, key, JSON.stringify(oldConfigs[category][key])]);
                     }
                } else if (category === "flows" || category === "triggers" || category === "messages"){
                     // Nested structures
                     for (const subcategory in oldConfigs[category]){
                          await this.pool.query('INSERT INTO settings (category, key, value) VALUES ($1, $2, $3)', [category, subcategory, JSON.stringify(oldConfigs[category][subcategory])]);
                     }
                }
            }
            console.log('✅ DB seeds aplicados.');
        }
    }

    async updateBotStatus(status, qr_code = null) {
        let query;
        let values;

        if (qr_code) {
            query = 'UPDATE bot_status SET status = $1, qr_code = $2, last_update = CURRENT_TIMESTAMP WHERE id = 1';
            values = [status, qr_code];
        } else {
            query = 'UPDATE bot_status SET status = $1, last_update = CURRENT_TIMESTAMP WHERE id = 1';
            values = [status];
        }

        try {
            await this.pool.query(query, values);
        } catch (error) {
            console.error('Erro ao atualizar status do bot no DB:', error);
        }
    }

    async getBotStatus() {
        try {
            const result = await this.pool.query('SELECT * FROM bot_status WHERE id = 1');
            return result.rows[0];
        } catch (error) {
            console.error('Erro ao obter status do bot do DB:', error);
            return null;
        }
    }

    async getProfessionals(activeOnly = true) {
        try {
            const query = activeOnly
                ? 'SELECT p.* FROM professionals p INNER JOIN users u ON u.professional_id = p.id WHERE u.active = true ORDER BY p.name ASC'
                : 'SELECT p.* FROM professionals p INNER JOIN users u ON u.professional_id = p.id ORDER BY p.name ASC';
            const result = await this.pool.query(query);
            return result.rows;
        } catch (error) {
            console.error('Erro ao obter profissionais do DB:', error.message);
            return [];
        }
    }

    async getServices(activeOnly = true) {
        try {
            const query = activeOnly
                ? 'SELECT * FROM services WHERE active = true ORDER BY category ASC, name ASC'
                : 'SELECT * FROM services ORDER BY category ASC, name ASC';
            const result = await this.pool.query(query);
            return result.rows;
        } catch (error) {
            console.error('Erro ao obter serviços do DB:', error.message);
            return [];
        }
    }

    async getProducts(activeOnly = true) {
        try {
            // Aliasing selling_price -> price para compatibilidade com o bot
            const query = activeOnly
                ? 'SELECT *, selling_price as price FROM products WHERE active = true AND show_in_bot = true AND stock_quantity > 0 ORDER BY name ASC'
                : 'SELECT *, selling_price as price FROM products ORDER BY name ASC';
            const result = await this.pool.query(query);
            return result.rows;
        } catch (error) {
            console.error('Erro ao obter produtos do DB:', error.message);
            return [];
        }
    }

    async getAppointmentsByDateRange(dateFrom, dateTo, { professionalId = null, statuses = ['scheduled', 'confirmed'] } = {}) {
        try {
            const params = [dateFrom, dateTo, statuses];
            let query = `
                SELECT *
                FROM appointments
                WHERE appointment_date BETWEEN $1 AND $2
                  AND status = ANY($3)
            `;

            if (professionalId) {
                params.push(professionalId);
                query += ` AND professional_id = $${params.length}`;
            }

            query += ' ORDER BY appointment_date ASC, appointment_time ASC';
            const result = await this.pool.query(query, params);
            return result.rows;
        } catch (error) {
            console.error('Erro ao obter agendamentos do DB:', error.message);
            return [];
        }
    }

    async getBlockedSlotsByDateRange(dateFrom, dateTo, { professionalId = null } = {}) {
        try {
            const params = [dateFrom, dateTo];
            let query = `
                SELECT *
                FROM blocked_slots
                WHERE appointment_date BETWEEN $1 AND $2
                  AND active = true
            `;

            if (professionalId) {
                params.push(professionalId);
                query += ` AND professional_id = $${params.length}`;
            }

            query += ' ORDER BY appointment_date ASC, start_time ASC';
            const result = await this.pool.query(query, params);
            return result.rows;
        } catch (error) {
            console.error('Erro ao obter bloqueios do DB:', error.message);
            return [];
        }
    }

    async countActiveAppointmentsByPhone(phoneId) {
        try {
            const result = await this.pool.query(
                `SELECT COUNT(*)::int AS total
                 FROM appointments
                 WHERE phone_id = $1
                   AND status IN ('scheduled', 'confirmed')
                   AND appointment_date >= CURRENT_DATE`,
                [phoneId]
            );
            return result.rows[0]?.total || 0;
        } catch (error) {
            console.error('Erro ao contar agendamentos ativos por telefone:', error.message);
            return 0;
        }
    }

    async createAppointment(appointment) {
        const {
            phone_id,
            customer_name,
            customer_phone,
            customer_email,
            service_id,
            service_name,
            professional_id,
            professional_name,
            appointment_date,
            appointment_time,
            end_time,
            duration_min,
            source = 'whatsapp',
            notes = {}
        } = appointment;

        try {
            const result = await this.pool.query(
                `INSERT INTO appointments (
                    phone_id, customer_name, customer_phone, customer_email,
                    service_id, service_name, professional_id, professional_name,
                    appointment_date, appointment_time, end_time, duration_min, source, notes,
                    price, items, total_price
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
                RETURNING *`,
                [
                    phone_id, customer_name, customer_phone, customer_email,
                    service_id, service_name, professional_id, professional_name,
                    appointment_date, appointment_time, end_time, duration_min, source, JSON.stringify(notes),
                    appointment.price || 0, JSON.stringify(appointment.items || []), appointment.total_price || appointment.price || 0
                ]
            );

            return result.rows[0];
        } catch (error) {
            console.error('Erro ao criar agendamento no DB:', error.message);
            throw error;
        }
    }

    // ================================================
    // FEEDBACK LOOP — registra fallbacks para análise
    // ================================================
    // ================================================
    // CUSTOMERS — Gerenciamento de Clientes (Área do Cliente)
    // ================================================
    async getCustomer(phoneId) {
        try {
            const result = await this.pool.query('SELECT * FROM customers WHERE phone_id = $1', [phoneId]);
            return result.rows[0] || null;
        } catch (error) {
            console.error('Erro ao obter cliente do DB:', error.message);
            return null;
        }
    }

    async saveCustomer(customer) {
        const { phone_id, name, email, password_hash, whatsapp, preferences = {}, metadata = {} } = customer;
        const query = `
            INSERT INTO customers (phone_id, name, email, password_hash, whatsapp, preferences, metadata)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            ON CONFLICT (phone_id) DO UPDATE SET
                name = EXCLUDED.name,
                email = EXCLUDED.email,
                password_hash = COALESCE(EXCLUDED.password_hash, customers.password_hash),
                whatsapp = COALESCE(EXCLUDED.whatsapp, customers.whatsapp),
                preferences = customers.preferences || EXCLUDED.preferences,
                metadata = customers.metadata || EXCLUDED.metadata,
                updated_at = CURRENT_TIMESTAMP
            RETURNING *
        `;
        try {
            const result = await this.pool.query(query, [phone_id, name, email, password_hash, whatsapp, JSON.stringify(preferences), JSON.stringify(metadata)]);
            return result.rows[0];
        } catch (error) {
            console.error('Erro ao salvar cliente no DB:', error.message);
            throw error;
        }
    }

    async updateCustomerPreference(phoneId, style) {
        const query = `
            UPDATE customers 
            SET preferences = jsonb_set(COALESCE(preferences, '{}'::jsonb), '{preferred_styles}', 
                COALESCE(preferences->'preferred_styles', '[]'::jsonb) || jsonb_build_array($2::text))
            WHERE phone_id = $1
        `;
        try {
            await this.pool.query(query, [phoneId, style]);
        } catch (error) {
            console.error('Erro ao atualizar preferência do cliente:', error.message);
        }
    }

    async saveFallbackLog({ phone_id, nome, message, intent_guess = null, nivel = 1, context = {} }) {
        try {
            const safeContext = {
                etapa:              context.etapa || null,
                fluxo_atual:        context.fluxo_atual || null,
                ultima_intencao:    context.ultima_intencao || null,
                historico_resumido: Array.isArray(context.historico_resumido)
                                      ? context.historico_resumido.slice(-3)
                                      : []
            };

            await this.pool.query(
                `INSERT INTO fallback_logs (phone_id, nome, message, intent_guess, nivel, context)
                 VALUES ($1, $2, $3, $4, $5, $6)`,
                [phone_id, nome || 'Desconhecido', message, intent_guess, nivel, JSON.stringify(safeContext)]
            );
        } catch (error) {
            // Silencioso — não deve interromper o fluxo do bot
            console.error('[FallbackLog] Erro ao registrar:', error.message);
        }
    }

    async getUserActiveAppointments(phoneId) {
        try {
            const query = `
                SELECT * FROM appointments 
                WHERE phone_id = $1 
                  AND status IN ('scheduled', 'confirmed') 
                  AND appointment_date >= CURRENT_DATE 
                ORDER BY appointment_date ASC, appointment_time ASC
            `;
            const result = await this.pool.query(query, [phoneId]);
            return result.rows;
        } catch (error) {
            console.error('Erro ao obter agendamentos ativos do cliente:', error.message);
            return [];
        }
    }

    async updateCustomerData(phoneId, data) {
        const { name, email, password_hash, new_phone_id, whatsapp, late_cancellations, blocked_from_booking } = data;
        let query = 'UPDATE customers SET updated_at = CURRENT_TIMESTAMP';
        const values = [phoneId];
        let count = 2;

        if (name) {
            query += `, name = $${count++}`;
            values.push(name);
        }
        if (email) {
            query += `, email = $${count++}`;
            values.push(email);
        }
        if (password_hash) {
            query += `, password_hash = $${count++}`;
            values.push(password_hash);
        }
        
        if (whatsapp) {
            query += `, whatsapp = $${count++}`;
            values.push(whatsapp);
        }

        if (late_cancellations !== undefined) {
            query += `, late_cancellations = $${count++}`;
            values.push(late_cancellations);
        }

        if (blocked_from_booking !== undefined) {
            query += `, blocked_from_booking = $${count++}`;
            values.push(blocked_from_booking);
        }

        // Se o telefone mudar, precisamos ter cuidado pois ele é a PK
        if (new_phone_id) {
            query += `, phone_id = $${count++}`;
            values.push(new_phone_id);
        }

        query += ' WHERE phone_id = $1 RETURNING *';

        try {
            const result = await this.pool.query(query, values);
            return result.rows[0];
        } catch (error) {
            console.error('Erro ao atualizar dados do cliente:', error.message);
            throw error;
        }
    }

    async cancelAppointment(appointmentId, cancelledBy = 'sistema') {
        try {
            const query = `
                UPDATE appointments 
                SET status = 'cancelled', 
                    updated_at = CURRENT_TIMESTAMP,
                    notes = jsonb_set(notes, '{cancelled_by}', $2::jsonb)
                WHERE id = $1 
                RETURNING *
            `;
            const result = await this.pool.query(query, [appointmentId, JSON.stringify(cancelledBy)]);
            return result.rows[0];
        } catch (error) {
            console.error('Erro ao cancelar agendamento:', error.message);
            throw error;
        }
    }
}

module.exports = new DatabaseService();
