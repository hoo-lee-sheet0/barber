import { useEffect, useState, Fragment } from 'react';
import { Download, Mail, Phone, ChevronDown, ChevronUp, ExternalLink, MessageCircle, Calendar, Hash, FileText, RefreshCw, Plus, Trash2, Send, CheckCircle2, AlertCircle, Search, Filter, X } from 'lucide-react';
import { API_URL, fetchWithAuth } from '../api';

export default function Leads() {
  const [leads, setLeads] = useState([]);
  const [recipients, setRecipients] = useState([]);
  const [newEmail, setNewEmail] = useState('');
  const [expandedLeadId, setExpandedLeadId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState(null); // 'success' | 'error' | null
  
  // Filtros
  const [filterName, setFilterName] = useState('');
  const [filterDates, setFilterDates] = useState({ start: '', end: '' });
  const [filterLimit, setFilterLimit] = useState(50);
  const [selectedRecipients, setSelectedRecipients] = useState([]);

  // Modal de Exportação
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportType, setExportType] = useState(null); // 'pdf' | 'csv' | 'email'
  const [exportDates, setExportDates] = useState({
    start: new Date().toISOString().split('T')[0],
    end: new Date().toISOString().split('T')[0]
  });
  const [exportFilterName, setExportFilterName] = useState('');

  const handleHideLead = async (id) => {
    try {
      const res = await fetchWithAuth(`${API_URL}/api/leads/${id}/hide`, { method: 'PATCH' });
      if (res.ok) {
        setLeads(prev => prev.filter(lead => lead.id !== id));
      }
    } catch (e) {
      console.error(e);
    }
  };

  const fetchLeads = () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (filterName) params.append('name', filterName);
    if (filterDates.start) params.append('startDate', filterDates.start);
    if (filterDates.end) params.append('endDate', filterDates.end);
    params.append('limit', filterLimit);

    fetchWithAuth(`${API_URL}/api/leads?${params.toString()}`)
      .then(r => r.json())
      .then(d => { setLeads(d.data || d); setLoading(false); })
      .catch(e => { console.error(e); setLoading(false); });
  };

  const fetchRecipients = () => {
    fetchWithAuth(`${API_URL}/api/export-recipients`)
      .then(r => r.json())
      .then(d => {
        const list = Array.isArray(d) ? d : [];
        setRecipients(list);
        // Marcar todos por padrão na primeira carga
        if (selectedRecipients.length === 0) {
          setSelectedRecipients(list.map(r => r.email));
        }
      })
      .catch(e => console.error(e));
  };

  useEffect(() => {
    fetchLeads();
  }, [filterLimit, filterDates.start, filterDates.end]);

  useEffect(() => {
    fetchRecipients();
  }, []);

  const handleAddRecipient = async () => {
    if (!newEmail || !newEmail.includes('@')) return;
    try {
      const res = await fetchWithAuth(`${API_URL}/api/export-recipients`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: newEmail })
      });
      if (res.ok) {
        setNewEmail('');
        fetchRecipients();
      }
    } catch (e) { console.error(e); }
  };

  const handleDeleteRecipient = async (id) => {
    try {
      await fetchWithAuth(`${API_URL}/api/export-recipients/${id}`, { method: 'DELETE' });
      fetchRecipients();
    } catch (e) { console.error(e); }
  };

  const toggleRecipient = (email) => {
    setSelectedRecipients(prev => 
      prev.includes(email) ? prev.filter(e => e !== email) : [...prev, email]
    );
  };

  const handleExport = async () => {
    const type = exportType;
    const { start, end } = exportDates;
    
    setExporting(true);
    setExportStatus(null);

    try {
      if (type === 'email') {
        const res = await fetchWithAuth(`${API_URL}/api/leads/export-email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            startDate: start, 
            endDate: end, 
            name: exportFilterName,
            recipients: selectedRecipients
          })
        });
        if (res.ok) {
          setExportStatus('success');
          setIsExportModalOpen(false);
        } else {
          setExportStatus('error');
        }
      } else {
        const endpoint = type === 'pdf' ? 'export-pdf' : 'export-csv';
        const res = await fetchWithAuth(`${API_URL}/api/leads/${endpoint}`, { 
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ startDate: start, endDate: end, name: exportFilterName })
        });

        if (res.ok) {
          const blob = await res.blob();
          const url = window.URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `leads_${type}_${start}_${end}.${type}`;
          document.body.appendChild(a);
          a.click();
          window.URL.revokeObjectURL(url);
          document.body.removeChild(a);
          setExportStatus('success');
          setIsExportModalOpen(false);
        } else {
          setExportStatus('error');
        }
      }
    } catch (e) {
      console.error(e);
      setExportStatus('error');
    } finally {
      setExporting(false);
      setTimeout(() => setExportStatus(null), 5000);
    }
  };

  const openExportModal = (type) => {
    setExportType(type);
    setExportFilterName(filterName);
    setIsExportModalOpen(true);
  };

  const formatWhatsAppLink = (phone) => {
    if (!phone) return null;
    const cleanPhone = phone.replace(/\D/g, '');
    const finalPhone = cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`;
    return `https://wa.me/${finalPhone}`;
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-white/5 pb-6">
        <div>
          <h1 className="text-3xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-white to-gray-400">Contatos e Leads</h1>
          <p className="text-textMuted mt-1">Gerencie os clientes captados pelos fluxos automáticos.</p>
        </div>
        <div className="flex flex-wrap gap-3 w-full sm:w-auto">
          <button 
            onClick={() => openExportModal('pdf')}
            disabled={exporting}
            className={`flex-1 sm:flex-none flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl font-bold shadow-lg transition-all ${
              exportStatus === 'success' ? 'bg-emerald-500 text-white shadow-emerald-500/20' :
              exportStatus === 'error' ? 'bg-red-500 text-white shadow-red-500/20' :
              'bg-primary text-secondary shadow-primary/20 hover:scale-105 active:scale-95'
            } disabled:opacity-50 disabled:cursor-not-allowed`}
          >
            {exporting ? <RefreshCw className="w-4 h-4 animate-spin" /> : 
             exportStatus === 'success' ? <CheckCircle2 className="w-4 h-4" /> :
             exportStatus === 'error' ? <AlertCircle className="w-4 h-4" /> : <Download className="w-4 h-4" />}
            <span className="whitespace-nowrap">
              {exporting ? 'Exportando...' : 
               exportStatus === 'success' ? 'Download Concluído!' :
               exportStatus === 'error' ? 'Erro no download' : 'Baixar PDF'}
            </span>
          </button>
          <button 
            onClick={() => openExportModal('email')}
            className="flex items-center justify-center gap-2 px-6 py-2.5 bg-white/5 text-primary border border-primary/20 hover:bg-primary/10 rounded-xl font-bold transition-all"
          >
            <Mail className="w-4 h-4" />
            Enviar E-mail
          </button>
        </div>
      </header>

      {/* BARRA DE FILTROS */}
      <div className="glass-panel p-4 rounded-2xl border border-white/5 flex flex-wrap items-center gap-4">
        <div className="flex-1 min-w-[200px] relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-textMuted" />
            <input 
              type="text"
              placeholder="Buscar por nome..."
              value={filterName}
              onChange={(e) => setFilterName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && fetchLeads()}
              className="w-full bg-white/5 border border-white/10 rounded-xl pl-12 pr-4 py-2.5 text-sm text-white focus:outline-none focus:border-primary/50 transition-all"
            />
        </div>
        
        <div className="flex items-center gap-2 bg-white/5 p-1 rounded-xl border border-white/10">
            <div className="flex items-center gap-2 px-3 py-1.5 bg-white/5 rounded-lg">
                <Calendar className="w-3.5 h-3.5 text-textMuted" />
                <input 
                  type="date"
                  value={filterDates.start}
                  onChange={(e) => setFilterDates(prev => ({ ...prev, start: e.target.value }))}
                  className="bg-transparent border-0 text-xs text-white focus:outline-none font-mono"
                />
            </div>
            <span className="text-textMuted text-xs">até</span>
            <div className="flex items-center gap-2 px-3 py-1.5 bg-white/5 rounded-lg">
                <Calendar className="w-3.5 h-3.5 text-textMuted" />
                <input 
                  type="date"
                  value={filterDates.end}
                  onChange={(e) => setFilterDates(prev => ({ ...prev, end: e.target.value }))}
                  className="bg-transparent border-0 text-xs text-white focus:outline-none font-mono"
                />
            </div>
            {(filterDates.start || filterDates.end || filterName) && (
              <button 
                onClick={() => { setFilterName(''); setFilterDates({ start: '', end: '' }); setTimeout(fetchLeads, 10); }}
                className="p-1.5 hover:bg-white/10 rounded-lg text-red-400"
              >
                <X className="w-4 h-4" />
              </button>
            )}
        </div>

        <div className="flex items-center gap-3">
            <span className="text-xs text-textMuted font-bold uppercase tracking-wider">Limite:</span>
            <select 
              value={filterLimit}
              onChange={(e) => setFilterLimit(e.target.value)}
              className="bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:outline-none focus:border-primary/50"
            >
              <option value="10">10</option>
              <option value="25">25</option>
              <option value="50">50</option>
              <option value="100">100</option>
              <option value="all">Todos</option>
            </select>
            <button 
              onClick={fetchLeads}
              className="p-2.5 bg-primary text-secondary rounded-xl hover:scale-105 active:scale-95 transition-all shadow-lg shadow-primary/20"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 text-white min-w-0">
        {/* Tabela de Leads */}
        <div className="lg:col-span-8 xl:col-span-9 space-y-4 min-w-0 overflow-hidden">
          <div className="glass-panel rounded-3xl border border-white/5 shadow-2xl flex flex-col max-h-[calc(100vh-320px)]">
            <div className="overflow-auto flex-1">
              <table className="w-full text-left text-sm border-separate border-spacing-0">
                <thead className="bg-[#1a1d24] text-textMuted sticky top-0 z-10 shadow-sm">
                  <tr>
                    <th className="px-6 py-4 font-medium">Data/Hora</th>
                    <th className="px-6 py-4 font-medium">Nome</th>
                    <th className="px-6 py-4 font-medium">Contato</th>
                    <th className="px-6 py-4 font-medium">Último Protocolo</th>
                    <th className="px-6 py-4 font-medium">Pedidos</th>
                    <th className="px-6 py-4 font-medium text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2a2e37]/50">
                  {leads.length > 0 ? leads.map((lead) => {
                    const latestRequest = lead.requests?.[0] || {};
                    return (
                        <Fragment key={lead.id}>
                          <tr 
                            onClick={() => setExpandedLeadId(expandedLeadId === lead.id ? null : lead.id)}
                            className={`hover:bg-white/5 transition-all cursor-pointer ${expandedLeadId === lead.id ? 'bg-primary/5' : ''}`}
                          >
                            <td className="px-6 py-4 text-textMuted whitespace-nowrap">
                              <div className="flex items-center gap-2 text-xs">
                                <Calendar className="w-3 h-3" />
                                {new Date(lead.salvo_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                              </div>
                            </td>
                            <td className="px-6 py-4">
                                <div className="font-medium text-white">{lead.nome || 'N/A'}</div>
                                <div className="text-[10px] text-textMuted flex items-center gap-1 uppercase tracking-tighter">
                                  <Hash className="w-2.5 h-2.5" /> {lead.id.substring(0, 8)}...
                                </div>
                            </td>
                            <td className="px-6 py-4">
                              <div className="flex flex-col gap-1">
                                {lead.telefone && (
                                  <a 
                                    href={formatWhatsAppLink(lead.telefone)} 
                                    target="_blank" 
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="flex items-center gap-2 text-primary hover:text-primaryLight transition-colors group"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                    <span className="text-sm font-medium">{lead.telefone}</span>
                                    <ExternalLink className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 transition-opacity" />
                                  </a>
                                )}
                                {lead.email && (
                                  <div className="flex items-center gap-2 text-textMuted text-xs">
                                    <Mail className="w-3 h-3" /> {lead.email}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              <span className="px-3 py-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-full text-xs font-mono">
                                {latestRequest.protocolo || 'N/A'}
                              </span>
                            </td>
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-2">
                                <span className="capitalize text-textMuted text-xs font-bold bg-white/5 px-3 py-1 rounded-full tracking-wide">
                                  {lead.requests?.length || 0}
                                </span>
                                {lead.requests?.some(r => r.tipo_fluxo === 'Recado para Atendimento') && (
                                  <span className="px-2 py-0.5 bg-red-500/20 text-red-400 border border-red-500/20 rounded text-[10px] font-bold animate-pulse">
                                    RECADO
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              <div className="flex justify-end items-center gap-3">
                                 <button 
                                   onClick={(e) => { e.stopPropagation(); handleHideLead(lead.id); }}
                                   className="p-2 text-textMuted hover:text-red-400 hover:bg-red-400/10 rounded-xl transition-all border border-white/5 hover:border-red-400/20 bg-white/5"
                                   title="Esconder Lead"
                                 >
                                   <Trash2 className="w-4 h-4" />
                                 </button>
                                 {expandedLeadId === lead.id ? <ChevronUp className="w-4 h-4 text-primary" /> : <ChevronDown className="w-4 h-4 text-textMuted" />}
                              </div>
                            </td>
                          </tr>
                          {/* LINHA EXPANSÍVEL: HISTÓRICO DE PEDIDOS */}
                          {expandedLeadId === lead.id && (
                            <tr className="bg-primary/5 border-l-2 border-primary animate-in slide-in-from-top-1 duration-200">
                              <td colSpan="6" className="px-8 py-8">
                                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                                  {/* LADO ESQUERDO: TIMELINE DE PEDIDOS */}
                                  <div className="lg:col-span-8 space-y-6">
                                    <div className="flex items-center justify-between">
                                      <div className="flex items-center gap-2 text-primary font-bold text-xs uppercase tracking-widest">
                                          <FileText className="w-4 h-4" /> Histórico de Solicitações
                                      </div>
                                      <span className="text-[10px] text-textMuted bg-white/5 px-2 py-1 rounded-lg">
                                        {lead.requests?.length} registros encontrados
                                      </span>
                                    </div>

                                    <div className="space-y-4">
                                      {lead.requests?.map((req) => (
                                        <div key={req.id} className="relative pl-6 border-l border-white/10 pb-6 last:pb-0">
                                          <div className={`absolute left-[-5px] top-0 w-2.5 h-2.5 rounded-full ${req.tipo_fluxo === 'Recado para Atendimento' ? 'bg-red-500 shadow-red-500/50' : 'bg-primary shadow-primary/50'} shadow-lg`}></div>
                                          <div className={`glass-panel p-5 rounded-2xl border ${req.tipo_fluxo === 'Recado para Atendimento' ? 'border-red-500/30 bg-red-500/5 shadow-lg shadow-red-500/10' : 'border-white/5'} space-y-4`}>
                                            <div className="flex flex-wrap justify-between items-start gap-2">
                                              <div>
                                                <div className="flex items-center gap-2 mb-1">
                                                  <span className="text-sm font-bold text-white uppercase tracking-wide">{req.tipo_fluxo}</span>
                                                  <span className="px-2 py-0.5 bg-primary/20 text-primary rounded text-[10px] font-mono">{req.protocolo}</span>
                                                </div>
                                                <div className="text-[10px] text-textMuted flex items-center gap-1">
                                                  <Calendar className="w-2.5 h-2.5" />
                                                  {new Date(req.criado_em).toLocaleString('pt-BR')}
                                                </div>
                                              </div>
                                              <span className="text-[10px] px-2 py-1 bg-white/5 rounded-lg text-textMuted">Status: {req.status}</span>
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                               {req.detalhes && Object.entries(req.detalhes).map(([key, val]) => (
                                                  <div key={key} className="flex flex-col">
                                                    <span className="text-[10px] text-textMuted uppercase font-bold">{key.replace(/_/g, ' ')}</span>
                                                    <span className="text-sm text-white">{val}</span>
                                                  </div>
                                               ))}
                                            </div>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                  
                                  {/* LADO DIREITO: AÇÕES E PERFIL */}
                                  <div className="lg:col-span-4 space-y-6">
                                     <div className="flex items-center gap-2 text-primary font-bold text-xs uppercase tracking-widest">
                                        <MessageCircle className="w-4 h-4" /> Ações de Contato
                                     </div>
                                     <div className="flex flex-col gap-3">
                                        <a 
                                          href={formatWhatsAppLink(lead.telefone)} 
                                          target="_blank" 
                                          rel="noopener noreferrer"
                                          className="flex items-center justify-center gap-2 px-6 py-4 bg-emerald-500 text-white rounded-2xl text-sm font-bold hover:bg-emerald-600 transition-all shadow-lg shadow-emerald-500/20"
                                        >
                                          <MessageCircle className="w-5 h-5" /> Iniciar Chat
                                        </a>
                                        {lead.email && (
                                          <a 
                                            href={`mailto:${lead.email}`}
                                            className="flex items-center justify-center gap-2 px-6 py-4 bg-white/5 text-white border border-white/10 rounded-2xl text-sm font-bold hover:bg-white/10 transition-all text-center"
                                          >
                                            <Mail className="w-5 h-5" /> Enviar E-mail
                                          </a>
                                        )}
                                     </div>

                                     <div className="p-6 bg-[#0d0f14] rounded-2xl border border-white/5 space-y-4">
                                        <div className="text-xs font-bold text-textMuted uppercase tracking-wider border-b border-white/5 pb-2">Resumo do Perfil</div>
                                        <div className="space-y-2">
                                          <div className="flex justify-between text-xs">
                                            <span className="text-textMuted">Primeiro Contato</span>
                                            <span className="text-white">{new Date(lead.salvo_em).toLocaleDateString('pt-BR')}</span>
                                          </div>
                                          <div className="flex justify-between text-xs">
                                            <span className="text-textMuted">Total de Pedidos</span>
                                            <span className="text-primary font-bold">{lead.requests?.length}</span>
                                          </div>
                                        </div>
                                     </div>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                    );
                  }) : (
                    <tr>
                      <td colSpan="6" className="px-6 py-8 text-center text-textMuted">
                        {loading ? (
                          <div className="flex items-center justify-center gap-2">
                            <RefreshCw className="w-4 h-4 animate-spin" /> Carregando leads...
                          </div>
                        ) : 'Nenhum lead encontrado.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Card de Destinatários de Exportação */}
        <div className="lg:col-span-4 xl:col-span-3 space-y-6 min-w-0">
           <div className="glass-panel p-6 rounded-3xl border border-white/5 space-y-6 lg:sticky lg:top-24 shadow-2xl relative overflow-hidden">
              <div className="space-y-1">
                <h3 className="text-lg font-semibold text-white flex items-center gap-2">
                  <Mail className="w-5 h-5 text-primary" /> Destinatários
                </h3>
                <p className="text-xs text-textMuted uppercase tracking-widest font-bold">Relatórios por E-mail</p>
              </div>

              <div className="space-y-3">
                {recipients.map((rec) => (
                  <div key={rec.id} className="flex items-center justify-between group bg-white/5 p-3 rounded-2xl border border-white/5 hover:border-primary/20 transition-all">
                    <div className="flex items-center gap-3 min-w-0">
                      <input 
                        type="checkbox"
                        checked={selectedRecipients.includes(rec.email)}
                        onChange={() => toggleRecipient(rec.email)}
                        className="w-4 h-4 rounded border-white/10 bg-white/5 text-primary focus:ring-primary/20"
                      />
                      <span className="text-sm text-textMuted truncate">{rec.email}</span>
                    </div>
                    <button 
                      onClick={() => handleDeleteRecipient(rec.id)}
                      className="p-1.5 text-textMuted hover:text-red-400 hover:bg-red-400/10 rounded-lg transition-all"
                      title="Remover E-mail"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="space-y-3 pt-4 border-t border-white/5">
                <div className="relative">
                  <input 
                    type="email"
                    placeholder="Novo e-mail..."
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-primary/50"
                  />
                  <button 
                    onClick={handleAddRecipient}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 bg-primary text-secondary rounded-lg hover:scale-105 transition-all"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-[10px] text-textMuted leading-relaxed">
                  Os e-mails marcados receberão o relatório quando você clicar em <strong>Enviar Relatório</strong>.
                </p>
              </div>
           </div>
        </div>
      </div>

      {/* MODAL DE EXPORTAÇÃO */}
      {isExportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-300">
          <div className="glass-panel w-full max-w-md p-8 rounded-3xl border border-white/10 shadow-2xl space-y-6 animate-in zoom-in-95 duration-200">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-primary/20 rounded-2xl flex items-center justify-center">
                {exportType === 'email' ? <Mail className="w-6 h-6 text-primary" /> : <Calendar className="w-6 h-6 text-primary" />}
              </div>
              <div>
                <h3 className="text-xl font-bold text-white">
                  {exportType === 'email' ? 'Enviar Relatório' : 'Exportar Relatório'}
                </h3>
                <p className="text-sm text-textMuted uppercase tracking-widest font-bold">
                  {exportType === 'email' ? `${selectedRecipients.length} destinatários selecionados` : `Formato: ${exportType?.toUpperCase()}`}
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-bold text-textMuted uppercase tracking-wider">Filtrar por Nome (Opcional)</label>
                <div className="relative">
                  <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-textMuted" />
                  <input 
                    type="text" 
                    value={exportFilterName}
                    onChange={(e) => setExportFilterName(e.target.value)}
                    placeholder="Ex: João Silva"
                    className="w-full bg-white/5 border border-white/10 rounded-xl pl-12 pr-4 py-3 text-white focus:outline-none focus:border-primary/50 transition-all"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-textMuted uppercase tracking-wider">Início</label>
                  <input 
                    type="date" 
                    value={exportDates.start}
                    onChange={(e) => setExportDates(prev => ({ ...prev, start: e.target.value }))}
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-primary/50 transition-all font-mono"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-bold text-textMuted uppercase tracking-wider">Fim</label>
                  <input 
                    type="date" 
                    value={exportDates.end}
                    onChange={(e) => setExportDates(prev => ({ ...prev, end: e.target.value }))}
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-primary/50 transition-all font-mono"
                  />
                </div>
              </div>
            </div>

            {exportType === 'email' && selectedRecipients.length === 0 && (
              <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl flex items-center gap-3 text-red-400">
                <AlertCircle className="w-5 h-5 flex-shrink-0" />
                <p className="text-xs">Nenhum e-mail selecionado na barra lateral!</p>
              </div>
            )}

            <div className="flex gap-3 pt-2">
              <button 
                onClick={() => setIsExportModalOpen(false)}
                className="flex-1 px-6 py-3 bg-white/5 text-white rounded-xl font-bold border border-white/5 hover:bg-white/10 transition-all"
              >
                Cancelar
              </button>
              <button 
                onClick={handleExport}
                disabled={exportType === 'email' && selectedRecipients.length === 0}
                className="flex-1 px-6 py-3 bg-primary text-secondary rounded-xl font-bold shadow-lg shadow-primary/20 hover:scale-[1.02] active:scale-95 transition-all disabled:opacity-50"
              >
                {exporting ? 'Processando...' : exportType === 'email' ? 'Enviar Agora' : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
