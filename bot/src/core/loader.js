const db = require('../services/DatabaseService');

class ConfigLoader {
  constructor() {
    this.cache = null;
  }

  clearCache() {
    this.cache = null;
  }

  /**
   * 🚀 Carrega todas as configurações estritamente do Banco de Dados.
   * Transforma a estrutura plana do DB para o formato esperado pelo Bot.
   */
  async loadAll() {
    console.log('🔄 Carregando configurações do Banco de Dados...');
    
    try {
      const dbConfigs = await db.getSettings();
      const merged = {};

      // 1. Processa Categorias de Raiz (Empresa, Menu, Serviços, etc)
      // No DB estão como [categoria]:[key]. Mesclamos tudo no objeto da categoria.
      const rootCategories = ['company', 'menu', 'services', 'intents'];
      rootCategories.forEach(cat => {
        if (dbConfigs[cat]) {
          // Mesclamos todas as chaves da categoria (ex: principal, atendimento)
          merged[cat] = { ...dbConfigs[cat] };
          // Se houver uma chave 'principal', espalhamos ela de volta na raiz do objeto 
          // para manter compatibilidade com this.configs.company.empresa
          if (dbConfigs[cat].principal) {
            Object.assign(merged[cat], typeof dbConfigs[cat].principal === 'object' ? dbConfigs[cat].principal : {});
          }
        }
      });

      // 2. Processa Categorias Mapeadas Especialmente
      if (dbConfigs.ai) {
        // 🔥 CORREÇÃO: Mescla o objeto 'config' (JSON blob) com as chaves separadas
        // As chaves individuais do DB têm precedência sobre o que estiver dentro do JSON 'config'
        const baseAI = typeof dbConfigs.ai.config === 'object' ? dbConfigs.ai.config : {};
        merged.ai = { ...baseAI, ...dbConfigs.ai };
        delete merged.ai.config; // Limpa para evitar redundância
      }
      
      if (dbConfigs.triggers) {
        merged.triggers = dbConfigs.triggers.tech || dbConfigs.triggers;
      }

      // 3. Processa Mensagens do Sistema
      merged.messages = dbConfigs.messages || {};

      // 4. Processa Fluxos Dinâmicos (Dicionário de JSONs)
      merged.flows = dbConfigs.flows || {};

      // 5. Injeta dados VIVOS das tabelas dinâmicas (Dashboard) para garantir sincronia
      try {
        const dynamicServices = await db.getServices(true);
        const dynamicStaff = await db.getProfessionals(true);
        const dynamicProducts = await db.getProducts(true);

        if (!merged.services) merged.services = {};
        merged.services.lista = dynamicServices;

        if (!merged.products) merged.products = {};
        merged.products.lista = dynamicProducts;

        if (!merged.company) merged.company = {};
        merged.company.staff = dynamicStaff;
        
        console.log(`✅ Sincronizados ${dynamicServices.length} serviços, ${dynamicProducts.length} produtos e ${dynamicStaff.length} profissionais do Dashboard.`);
      } catch (err) {
        console.warn('⚠️ Falha ao sincronizar dados dinâmicos do dashboard, usando fallback estático:', err.message);
      }

      this.cache = merged;
      return merged;
    } catch (e) {
      console.error('❌ Falha crítica ao carregar configurações do Banco de Dados:', e.message);
      throw e;
    }
  }

  // 🔥 Função mágica: substitui placeholders nas mensagens
  render(template, variables = {}) {
    if (!template) return '';
    
    // Suporta tanto strings simples quanto templates complexos
    return template.replace(/{([\w.]+)}/g, (match, key) => {
      const value = key.split('.').reduce((obj, k) => obj?.[k], variables);
      return value !== undefined ? value : match;
    });
  }
}

module.exports = ConfigLoader;
