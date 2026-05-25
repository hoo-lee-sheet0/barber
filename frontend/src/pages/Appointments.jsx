import { useEffect, useState, Fragment } from 'react';
import { Calendar, Clock, User, Phone, CheckCircle2, XCircle, AlertCircle, RefreshCw, Search, Filter, MessageCircle, ExternalLink, ChevronDown, ChevronUp, MoreVertical, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { API_URL, fetchWithAuth } from '../api';

export default function Appointments() {
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('');
  const [filterProfessional, setFilterProfessional] = useState('');
  const [filterDates, setFilterDates] = useState({ start: '', end: '' });
  const [expandedId, setExpandedId] = useState(null);
  
  // Modal de Produto
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [selectedApp, setSelectedApp] = useState(null);
  const [productForm, setProductForm] = useState({ name: '', price: '' });
  const [addingProduct, setAddingProduct] = useState(false);
  const [products, setProducts] = useState([]);

  // Modal de Desconto
  const [isDiscountModalOpen, setIsDiscountModalOpen] = useState(false);
  const [discountForm, setDiscountForm] = useState({ description: '', value: '' });
  const [applyingDiscount, setApplyingDiscount] = useState(false);

  const fetchAppointments = () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (filterStatus) params.append('status', filterStatus);
    if (filterProfessional) params.append('professional_id', filterProfessional);
    if (filterDates.start) params.append('startDate', filterDates.start);
    if (filterDates.end) params.append('endDate', filterDates.end);

    fetchWithAuth(`${API_URL}/api/appointments?${params.toString()}`)
      .then(r => r.json())
      .then(d => {
        setAppointments(d.data || []);
        setLoading(false);
      })
      .catch(e => {
        console.error(e);
        setLoading(false);
      });
  };

  const fetchProducts = () => {
    fetchWithAuth(`${API_URL}/api/products?activeOnly=true`)
      .then(r => r.json())
      .then(d => setProducts(d || []))
      .catch(console.error);
  };

  useEffect(() => {
    fetchAppointments();
    fetchProducts();
  }, [filterStatus, filterProfessional, filterDates.start, filterDates.end]);

  const handleStatusUpdate = async (id, newStatus) => {
    try {
      const res = await fetchWithAuth(`${API_URL}/api/appointments/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus })
      });
      if (res.ok) {
        setAppointments(prev => prev.map(app => app.id === id ? { ...app, status: newStatus } : app));
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleAddProduct = async (e) => {
    e.preventDefault();
    if (!productForm.name || !productForm.price) return;
    
    setAddingProduct(true);
    try {
      const res = await fetchWithAuth(`${API_URL}/api/appointments/${selectedApp.id}/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: productForm.name, price: parseFloat(productForm.price) })
      });
      if (res.ok) {
        const updatedApp = await res.json();
        setAppointments(prev => prev.map(a => a.id === updatedApp.id ? updatedApp : a));
        setIsProductModalOpen(false);
        setProductForm({ name: '', price: '' });
      }
    } catch (e) {
      console.error(e);
    } finally {
      setAddingProduct(false);
    }
  };

  const handleApplyDiscount = async (e) => {
    e.preventDefault();
    if (!discountForm.description || !discountForm.value) return;
    
    setApplyingDiscount(true);
    try {
      const res = await fetchWithAuth(`${API_URL}/api/appointments/${selectedApp.id}/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          name: `Desconto: ${discountForm.description}`, 
          price: -Math.abs(parseFloat(discountForm.value)) 
        })
      });
      if (res.ok) {
        const updatedApp = await res.json();
        setAppointments(prev => prev.map(a => a.id === updatedApp.id ? updatedApp : a));
        setIsDiscountModalOpen(false);
        setDiscountForm({ description: '', value: '' });
      }
    } catch (e) {
      console.error(e);
    } finally {
      setApplyingDiscount(false);
    }
  };

  const statusColors = {
    scheduled: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
    confirmed: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
    cancelled: 'bg-red-500/10 text-red-400 border-red-500/20',
    completed: 'bg-purple-500/10 text-purple-400 border-purple-500/20',
    no_show: 'bg-orange-500/10 text-orange-400 border-orange-500/20',
  };

  const statusLabels = {
    scheduled: 'Agendado',
    confirmed: 'Confirmado',
    cancelled: 'Cancelado',
    completed: 'Concluído',
    no_show: 'Faltou',
  };

  const formatWhatsAppLink = (phone) => {
    if (!phone) return null;
    const cleanPhone = phone.replace(/\D/g, '');
    const finalPhone = cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`;
    return `https://wa.me/${finalPhone}`;
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return '';
    // Pega apenas a parte da data YYYY-MM-DD
    const datePart = dateStr.split('T')[0];
    const [year, month, day] = datePart.split('-');
    return `${day}/${month}/${year}`;
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-[#262626] pb-6">
        <div>
          <h1 className="text-3xl font-bold text-white">Agendamentos</h1>
          <p className="text-neutral-400 mt-1">Gerencie a agenda da barbearia em tempo real.</p>
        </div>
        <button
          onClick={fetchAppointments}
          className="p-2.5 bg-emerald-500 text-white rounded-xl hover:scale-105 active:scale-95 transition-all shadow-lg shadow-emerald-500/20"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </header>

      {/* FILTROS */}
      <div className="bg-[#0A0A0A] p-4 rounded-2xl border border-[#262626] flex flex-wrap items-center gap-4">
        <div className="flex-1 min-w-[150px]">
          <select 
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-primary/50"
          >
            <option value="">Todos os Status</option>
            {Object.entries(statusLabels).map(([val, label]) => (
              <option key={val} value={val}>{label}</option>
            ))}
          </select>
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
        </div>
      </div>

      <div className="bg-[#0A0A0A] rounded-3xl border border-[#262626] shadow-2xl overflow-hidden">
        <div className="overflow-auto">
          <table className="w-full text-left text-sm border-separate border-spacing-0">
            <thead className="bg-[#121212] text-neutral-400 sticky top-0 z-10">
              <tr>
                <th className="px-6 py-4 font-medium">Data/Hora</th>
                <th className="px-6 py-4 font-medium">Cliente</th>
                <th className="px-6 py-4 font-medium">Serviço / Ticket</th>
                <th className="px-6 py-4 font-medium">Barbeiro</th>
                <th className="px-6 py-4 font-medium">Total</th>
                <th className="px-6 py-4 font-medium">Status</th>
                <th className="px-6 py-4 font-medium text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#262626]/50">
              {appointments.length > 0 ? appointments.map((app) => (
                <Fragment key={app.id}>
                  <tr
                    onClick={() => setExpandedId(expandedId === app.id ? null : app.id)}
                    className={`hover:bg-white/5 transition-all cursor-pointer ${expandedId === app.id ? 'bg-emerald-500/5' : ''}`}
                  >
                    <td className="px-6 py-4">
                      <div className="flex flex-col">
                        <span className="text-white font-medium">
                          {formatDate(app.appointment_date)}
                        </span>
                        <span className="text-xs text-neutral-400 flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {app.appointment_time.substring(0, 5)}
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-col">
                        <span className="text-white">{app.customer_name || 'Não informado'}</span>
                        <span className="text-xs text-neutral-400">{app.customer_phone}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                       <span className="text-white font-medium">{app.service_name}</span>
                       {app.items?.length > 0 && <span className="ml-2 text-[10px] bg-emerald-500/20 text-emerald-400 px-1.5 py-0.5 rounded-md">+{app.items.length} itens</span>}
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-full bg-emerald-500/20 flex items-center justify-center text-[10px] text-emerald-400 font-bold">
                          {app.professional_name?.charAt(0) || '?'}
                        </div>
                        <span className="text-white">{app.professional_name}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                       <span className="text-white font-mono font-bold">R$ {parseFloat(app.total_price || 0).toFixed(2)}</span>
                    </td>
                    <td className="px-6 py-4">
                      <span className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${statusColors[app.status]}`}>
                        {statusLabels[app.status]}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                       <div className="flex justify-end gap-2">
                          {app.status === 'scheduled' && (
                            <button
                              onClick={(e) => { e.stopPropagation(); handleStatusUpdate(app.id, 'confirmed'); }}
                              className="p-2 bg-emerald-500/10 text-emerald-400 rounded-lg hover:bg-emerald-500/20 border border-emerald-500/20 transition-all"
                              title="Confirmar"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                            </button>
                          )}
                          {app.status !== 'cancelled' && (
                            <button
                              onClick={(e) => { e.stopPropagation(); handleStatusUpdate(app.id, 'cancelled'); }}
                              className="p-2 bg-red-500/10 text-red-400 rounded-lg hover:bg-red-500/20 border border-red-500/20 transition-all"
                              title="Cancelar"
                            >
                              <XCircle className="w-4 h-4" />
                            </button>
                          )}
                       </div>
                    </td>
                  </tr>
                  {expandedId === app.id && (
                    <tr className="bg-emerald-500/5 border-l-2 border-emerald-500 animate-in slide-in-from-top-1">
                       <td colSpan="7" className="px-8 py-6">
                          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                             <div className="space-y-4">
                                <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-widest">Detalhes do Agendamento</h4>
                                <div className="grid grid-cols-2 gap-x-6 gap-y-4">
                                   <div>
                                      <p className="text-[10px] text-neutral-400 uppercase font-bold">Duração</p>
                                      <p className="text-sm text-white">{app.duration_min} min</p>
                                   </div>
                                   <div>
                                      <p className="text-[10px] text-neutral-400 uppercase font-bold">Fonte</p>
                                      <p className="text-sm text-white capitalize">{app.source}</p>
                                   </div>
                                   <div>
                                      <p className="text-[10px] text-neutral-400 uppercase font-bold">Criado em</p>
                                      <p className="text-sm text-white">{new Date(app.created_at).toLocaleString('pt-BR')}</p>
                                   </div>
                                   <div className="col-span-2 pt-2">
                                      <a
                                        href={formatWhatsAppLink(app.customer_phone)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-3 px-4 py-2 bg-emerald-500/10 text-emerald-400 rounded-xl font-bold hover:bg-emerald-500/20 transition-all border border-emerald-500/20"
                                      >
                                        <MessageCircle className="w-4 h-4" /> Contato WhatsApp
                                      </a>
                                   </div>
                                </div>
                             </div>

                             <div className="space-y-4">
                                <div className="flex items-center justify-between">
                                   <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-widest">Ticket / Adicionais</h4>
                                    <div className="flex gap-2">
                                       <button
                                         onClick={(e) => { e.stopPropagation(); setSelectedApp(app); setIsDiscountModalOpen(true); }}
                                         className="p-1.5 bg-orange-500/20 text-orange-400 rounded-lg hover:bg-orange-500/30 transition-all flex items-center gap-1.5 text-[10px] font-bold border border-orange-500/20"
                                       >
                                          <XCircle className="w-3.5 h-3.5" /> Desconto
                                       </button>
                                       <button
                                         onClick={(e) => { e.stopPropagation(); setSelectedApp(app); setIsProductModalOpen(true); }}
                                         className="p-1.5 bg-emerald-500/20 text-emerald-400 rounded-lg hover:bg-emerald-500/30 transition-all flex items-center gap-1.5 text-[10px] font-bold"
                                       >
                                          <Plus className="w-3.5 h-3.5" /> Acrescentar Item
                                       </button>
                                    </div>
                                </div>
                                <div className="space-y-2 max-h-[150px] overflow-y-auto">
                                   <div className="flex justify-between items-center bg-white/5 p-2 rounded-lg border border-white/5">
                                      <span className="text-xs text-neutral-400">{app.service_name} (Serviço)</span>
                                      <span className="text-xs text-white font-mono">R$ {parseFloat(app.price || 0).toFixed(2)}</span>
                                   </div>
                                   {app.items?.map((item, idx) => (
                                     <div key={idx} className="flex justify-between items-center bg-white/5 p-2 rounded-lg border border-white/5 animate-in slide-in-from-right-1">
                                        <div className="flex items-center gap-2">
                                           <ShoppingBag className="w-3 h-3 text-emerald-400" />
                                           <span className="text-xs text-white">{item.name}</span>
                                        </div>
                                        <span className="text-xs text-white font-mono">R$ {parseFloat(item.price || 0).toFixed(2)}</span>
                                     </div>
                                   ))}
                                   {(!app.items || app.items.length === 0) && (
                                     <p className="text-[10px] text-neutral-400 italic text-center py-2">Nenhum produto adicional</p>
                                   )}
                                </div>
                                <div className="pt-2 border-t border-white/10 flex justify-between items-center">
                                   <span className="text-xs font-bold text-white uppercase">Total Final</span>
                                   <span className="text-lg font-bold text-emerald-400 font-mono">R$ {parseFloat(app.total_price || 0).toFixed(2)}</span>
                                </div>
                             </div>
                             
                             <div className="space-y-4">
                                <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-widest">Ações Rápidas</h4>
                                <div className="flex flex-col gap-2">
                                   {app.status === 'confirmed' && (
                                      <button
                                        onClick={(e) => { e.stopPropagation(); handleStatusUpdate(app.id, 'completed'); }}
                                        className="w-full flex items-center justify-center gap-3 px-6 py-3 bg-purple-500 text-white rounded-xl font-bold hover:bg-purple-600 transition-all shadow-lg shadow-purple-500/20"
                                      >
                                        <CheckCircle2 className="w-5 h-5" /> Finalizar Atendimento
                                      </button>
                                   )}
                                   {app.status === 'scheduled' && (
                                      <button
                                        onClick={(e) => { e.stopPropagation(); handleStatusUpdate(app.id, 'confirmed'); }}
                                        className="w-full flex items-center justify-center gap-3 px-6 py-3 bg-emerald-500 text-white rounded-xl font-bold hover:bg-emerald-600 transition-all shadow-lg shadow-emerald-500/20"
                                      >
                                        <CheckCircle2 className="w-5 h-5" /> Confirmar Presença
                                      </button>
                                   )}
                                </div>
                             </div>
                          </div>
                       </td>
                    </tr>
                  )}
                </Fragment>
              )) : (
                <tr>
                  <td colSpan="7" className="px-6 py-12 text-center text-neutral-400">
                    {loading ? (
                       <div className="flex items-center justify-center gap-3">
                          <RefreshCw className="w-4 h-4 animate-spin text-emerald-400" /> Carregando agenda...
                       </div>
                    ) : 'Nenhum agendamento encontrado.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL ADICIONAR PRODUTO */}
      {isProductModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-300">
           <div className="bg-[#0A0A0A] w-full max-w-md p-8 rounded-3xl border border-[#262626] shadow-2xl space-y-6 animate-in zoom-in-95 duration-200">
              <div className="flex items-center gap-3">
                 <div className="w-12 h-12 bg-emerald-500/20 rounded-2xl flex items-center justify-center">
                    <ShoppingBag className="w-6 h-6 text-emerald-400" />
                 </div>
                 <div>
                    <h3 className="text-xl font-bold text-white">Adicionar ao Ticket</h3>
                    <p className="text-xs text-neutral-400 uppercase tracking-widest font-bold">Venda casada / Upsell</p>
                 </div>
              </div>

              <form onSubmit={handleAddProduct} className="space-y-4">
                 <div className="space-y-2">
                    <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Produto</label>
                    <select
                      autoFocus
                      required
                      value={productForm.name}
                      onChange={(e) => {
                        const selectedProd = products.find(p => p.name === e.target.value);
                        setProductForm({
                          ...productForm,
                          name: e.target.value,
                          price: selectedProd ? selectedProd.price : ''
                        });
                      }}
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-emerald-500/50 transition-all appearance-none cursor-pointer"
                    >
                      <option value="" className="bg-secondary text-white">Selecione um produto...</option>
                      {products.map(p => (
                        <option key={p.id} value={p.name} className="bg-secondary text-white">
                          {p.name} (R$ {parseFloat(p.price || 0).toFixed(2)})
                        </option>
                      ))}
                    </select>
                 </div>
                 <div className="space-y-2">
                    <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Preço (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      placeholder="0.00"
                      value={productForm.price}
                      onChange={(e) => setProductForm({...productForm, price: e.target.value})}
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-emerald-500/50 transition-all font-mono"
                    />
                 </div>

                 <div className="flex gap-3 pt-4">
                    <button
                      type="button"
                      onClick={() => setIsProductModalOpen(false)}
                      className="flex-1 px-6 py-3 bg-white/5 text-white rounded-xl font-bold border border-white/5 hover:bg-white/10 transition-all"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={addingProduct}
                      className="flex-1 px-6 py-3 bg-emerald-500 text-white rounded-xl font-bold shadow-lg shadow-emerald-500/20 hover:scale-[1.02] active:scale-95 transition-all disabled:opacity-50"
                    >
                      {addingProduct ? 'Adicionando...' : 'Confirmar'}
                    </button>
                 </div>
              </form>
           </div>
        </div>
      )}

      {/* MODAL APLICAR DESCONTO */}
      {isDiscountModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-300">
           <div className="bg-[#0A0A0A] w-full max-w-md p-8 rounded-3xl border border-[#262626] shadow-2xl space-y-6 animate-in zoom-in-95 duration-200">
              <div className="flex items-center gap-3">
                 <div className="w-12 h-12 bg-orange-500/20 rounded-2xl flex items-center justify-center">
                    <XCircle className="w-6 h-6 text-orange-400" />
                 </div>
                 <div>
                    <h3 className="text-xl font-bold text-white">Aplicar Desconto</h3>
                    <p className="text-xs text-orange-400 uppercase tracking-widest font-bold">Redução de valor no ticket</p>
                 </div>
              </div>

              <form onSubmit={handleApplyDiscount} className="space-y-4">
                 <div className="space-y-2">
                    <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Descrição do Desconto</label>
                    <input
                      autoFocus
                      type="text"
                      required
                      placeholder="Ex: Cliente Especial / Cortesia"
                      value={discountForm.description}
                      onChange={(e) => setDiscountForm({...discountForm, description: e.target.value})}
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500/50 transition-all"
                    />
                 </div>
                 <div className="space-y-2">
                    <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Valor do Desconto (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      placeholder="0.00"
                      value={discountForm.value}
                      onChange={(e) => setDiscountForm({...discountForm, value: e.target.value})}
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-orange-500/50 transition-all font-mono"
                    />
                 </div>

                 <div className="flex gap-3 pt-4">
                    <button
                      type="button"
                      onClick={() => setIsDiscountModalOpen(false)}
                      className="flex-1 px-6 py-3 bg-white/5 text-white rounded-xl font-bold border border-white/5 hover:bg-white/10 transition-all"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={applyingDiscount}
                      className="flex-1 px-6 py-3 bg-orange-500 text-white rounded-xl font-bold shadow-lg shadow-orange-500/20 hover:scale-[1.02] active:scale-95 transition-all disabled:opacity-50"
                    >
                      {applyingDiscount ? 'Aplicando...' : 'Aplicar'}
                    </button>
                 </div>
              </form>
           </div>
        </div>
      )}
    </div>
  );
}

