import { useEffect, useState } from 'react';
import { TrendingUp, DollarSign, Users, Calendar, Filter, Download, PieChart as PieChartIcon, BarChart3, ArrowUpRight, ArrowDownRight, RefreshCw, Briefcase, ShoppingBag } from 'lucide-react';
import { API_URL, fetchWithAuth } from '../api';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, PieChart, Pie } from 'recharts';

export default function Finance() {
  const [stats, setStats] = useState({ by_professional: [], summary: {} });
  const [loading, setLoading] = useState(true);
  const [filterDates, setFilterDates] = useState(() => {
    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    return {
      start: firstOfMonth.toISOString().split('T')[0],
      end: tomorrow.toISOString().split('T')[0]
    };
  });

  const fetchStats = () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (filterDates.start) params.append('startDate', filterDates.start);
    if (filterDates.end) params.append('endDate', filterDates.end);

    fetchWithAuth(`${API_URL}/api/finance/stats?${params.toString()}`)
      .then(r => r.json())
      .then(d => {
        if (d && !d.error) {
          setStats(d);
        } else {
          console.warn('API de finanças retornou erro ou formato inválido:', d);
          setStats({ by_professional: [], summary: {} });
        }
        setLoading(false);
      })
      .catch(e => {
        console.error('Erro na busca de estatísticas:', e);
        setStats({ by_professional: [], summary: {} });
        setLoading(false);
      });
  };

  useEffect(() => {
    fetchStats();
  }, [filterDates.start, filterDates.end]);

  const COLORS = ['#10b981', '#3b82f6', '#8b5cf6', '#f59e0b', '#ef4444'];

  const kpis = [
    { 
      title: 'Faturamento Total', 
      value: `R$ ${parseFloat(stats.summary?.faturamento_total || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
      icon: DollarSign,
      color: 'text-emerald-400',
      bg: 'bg-emerald-400/10'
    },
    { 
      title: 'Atendimentos', 
      value: stats.summary?.total_atendimentos || 0,
      icon: Users,
      color: 'text-blue-400',
      bg: 'bg-blue-400/10'
    },
    { 
      title: 'Ticket Médio', 
      value: `R$ ${parseFloat(stats.summary?.ticket_medio || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
      icon: TrendingUp,
      color: 'text-purple-400',
      bg: 'bg-purple-400/10'
    }
  ];

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-[#262626] pb-6">
        <div>
          <h1 className="text-3xl font-bold text-white">Financeiro</h1>
          <p className="text-neutral-400 mt-1">Visão geral do faturamento e desempenho da equipe.</p>
        </div>
        <div className="flex items-center gap-3">
            <button
              onClick={fetchStats}
              className="p-2.5 bg-white/5 text-emerald-400 rounded-xl border border-white/5 hover:bg-white/10 transition-all"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button className="flex items-center gap-2 px-4 py-2.5 bg-emerald-500 text-white rounded-xl font-bold shadow-lg shadow-emerald-500/20 hover:scale-105 transition-all">
               <Download className="w-4 h-4" /> Exportar
            </button>
        </div>
      </header>

      {/* FILTROS */}
      <div className="bg-[#0A0A0A] p-4 rounded-2xl border border-[#262626] flex flex-wrap items-center gap-4">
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

      {/* KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {kpis.map((kpi, idx) => (
          <div key={idx} className="bg-[#0A0A0A] p-6 rounded-3xl border border-[#262626] flex items-center gap-4 shadow-xl relative overflow-hidden group">
            <div className={`p-4 rounded-2xl ${kpi.bg} ${kpi.color}`}>
              <kpi.icon className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-bold text-neutral-400 uppercase tracking-widest">{kpi.title}</p>
              <p className="text-2xl font-bold text-white mt-1">{kpi.value}</p>
            </div>
            <div className="absolute -right-4 -bottom-4 w-24 h-24 bg-emerald-500/5 rounded-full blur-2xl group-hover:bg-emerald-500/10 transition-colors"></div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Gráfico de Faturamento por Barbeiro */}
        <div className="lg:col-span-8 bg-[#0A0A0A] p-8 rounded-3xl border border-[#262626] shadow-2xl space-y-6">
           <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                 <BarChart3 className="w-5 h-5 text-emerald-400" /> Faturamento por Profissional
              </h3>
           </div>
           <div className="h-[300px] w-full min-h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats?.by_professional || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10" vertical={false} />
                  <XAxis dataKey="professional_name" stroke="#6b7280" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke="#6b7280" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(v) => `R$ ${v}`} />
                  <Tooltip
                    cursor={{ fill: '#ffffff05' }}
                    contentStyle={{ backgroundColor: '#121212', border: '1px solid #262626', borderRadius: '12px' }}
                    itemStyle={{ color: '#ffffff' }}
                  />
                  <Bar dataKey="faturamento_total" radius={[8, 8, 0, 0]}>
                    {(stats?.by_professional || []).map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
           </div>
        </div>

        {/* Share de Atendimentos */}
        <div className="lg:col-span-4 bg-[#0A0A0A] p-8 rounded-3xl border border-[#262626] shadow-2xl space-y-6">
           <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <PieChartIcon className="w-5 h-5 text-emerald-400" /> Share de Volume
           </h3>
           <div className="h-[200px] w-full relative">
              <ResponsiveContainer width="100%" height="100%">
                 <PieChart>
                    <Pie
                      data={stats?.by_professional || []}
                      innerRadius={60}
                      outerRadius={80}
                      paddingAngle={5}
                      dataKey="total_atendimentos"
                    >
                      {(stats?.by_professional || []).map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                       contentStyle={{ backgroundColor: '#121212', border: '1px solid #262626', borderRadius: '12px' }}
                    />
                 </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex items-center justify-center flex-col pointer-events-none">
                 <span className="text-2xl font-bold text-white">{stats.summary?.total_atendimentos || 0}</span>
                 <span className="text-[10px] text-neutral-400 uppercase font-bold">Total</span>
              </div>
           </div>
           <div className="space-y-3 pt-4 border-t border-white/5">
              {(stats?.by_professional || []).map((prof, idx) => (
                <div key={prof.professional_id || idx} className="flex items-center justify-between text-xs">
                   <div className="flex items-center gap-2">
                      <div className="w-2 h-2 rounded-full" style={{ backgroundColor: COLORS[idx % COLORS.length] }}></div>
                      <span className="text-neutral-400">{prof.professional_name || 'Desconhecido'}</span>
                   </div>
                   <span className="text-white font-bold">{prof.total_atendimentos || 0} atend.</span>
                </div>
              ))}
           </div>
        </div>
      </div>

      {/* Detalhes por Profissional */}
      <div className="bg-[#0A0A0A] rounded-3xl border border-[#262626] shadow-2xl overflow-hidden">
         <div className="p-6 border-b border-white/5 bg-white/2">
            <h3 className="text-lg font-bold text-white">Detalhamento por Equipe</h3>
         </div>
         <div className="overflow-auto">
            <table className="w-full text-left text-sm border-separate border-spacing-0">
               <thead className="bg-[#121212] text-neutral-400">
                  <tr>
                     <th className="px-6 py-4 font-medium uppercase tracking-wider text-[10px]">Barbeiro</th>
                     <th className="px-6 py-4 font-medium uppercase tracking-wider text-[10px]">Cortes</th>
                     <th className="px-6 py-4 font-medium uppercase tracking-wider text-[10px]">Ticket Médio</th>
                     <th className="px-6 py-4 font-medium uppercase tracking-wider text-[10px] text-right">Faturamento</th>
                  </tr>
               </thead>
               <tbody className="divide-y divide-white/5">
                  {(stats?.by_professional || []).map((prof, idx) => (
                    <tr key={prof.professional_id || idx} className="hover:bg-white/5 transition-all">
                       <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                             <div className="w-8 h-8 rounded-full bg-emerald-500/20 flex items-center justify-center text-xs text-emerald-400 font-bold">
                                {prof.professional_name?.charAt(0) || '?'}
                             </div>
                             <span className="text-white font-medium">{prof.professional_name || 'Desconhecido'}</span>
                          </div>
                       </td>
                       <td className="px-6 py-4">
                          <span className="px-3 py-1 bg-white/5 rounded-full text-neutral-400 text-xs">{prof.total_atendimentos || 0} unidades</span>
                       </td>
                       <td className="px-6 py-4 text-neutral-400 font-mono">
                          R$ {parseFloat(prof.ticket_medio || 0).toFixed(2)}
                       </td>
                       <td className="px-6 py-4 text-right">
                          <span className="text-emerald-400 font-bold">R$ {parseFloat(prof.faturamento_total || 0).toFixed(2)}</span>
                       </td>
                    </tr>
                  ))}
                  {(stats?.by_professional || []).length === 0 && (
                    <tr>
                       <td colSpan="4" className="px-6 py-12 text-center text-neutral-400 italic">
                          {loading ? 'Processando dados...' : 'Nenhum dado financeiro capturado no período.'}
                       </td>
                    </tr>
                  )}
               </tbody>
            </table>
         </div>
      </div>
    </div>
  );
}
