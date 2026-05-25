import { useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { MessageSquare, CheckCircle, AlertTriangle, TrendingUp, Brain, Percent, Power, PowerOff, RefreshCw, Activity, Calendar } from 'lucide-react';
import { API_URL, fetchWithAuth } from '../api';

export default function Dashboard() {
  const [metrics, setMetrics] = useState([]);
  const [botStatus, setBotStatus] = useState({ running: false, status: 'loading' });
  const [loadingAction, setLoadingAction] = useState(null);
  const [totalAppointments, setTotalAppointments] = useState(0);
  
  const fetchMetrics = () => {
    fetchWithAuth(`${API_URL}/api/metrics`)
      .then(r => r.json())
      .then(d => setMetrics(Array.isArray(d) ? d.reverse() : []))
      .catch(e => console.error(e));
  };

  const fetchBotStatus = () => {
    fetchWithAuth(`${API_URL}/api/bot/container-status`)
      .then(r => r.json())
      .then(d => setBotStatus(d))
      .catch(e => console.error(e));
  };

  const fetchAppointmentsCount = () => {
    fetchWithAuth(`${API_URL}/api/appointments?limit=1`)
      .then(r => r.json())
      .then(d => setTotalAppointments(d.pagination?.total || 0))
      .catch(e => console.error(e));
  };

  useEffect(() => {
    fetchMetrics();
    fetchBotStatus();
    fetchAppointmentsCount();
    
    // Polling do status do bot a cada 10 segundos
    const interval = setInterval(fetchBotStatus, 10000);
    return () => clearInterval(interval);
  }, []);

  const handleBotControl = async (action) => {
    setLoadingAction(action);
    try {
      const res = await fetchWithAuth(`${API_URL}/api/bot/control`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action })
      });
      if (res.ok) {
        // Aguarda um pouco para o container mudar de estado antes de atualizar
        setTimeout(fetchBotStatus, 2000);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingAction(null);
    }
  };

  const totalMsg = metrics.reduce((acc, curr) => acc + curr.total_mensagens, 0);
  const totalCorrect = metrics.reduce((acc, curr) => acc + curr.respostas_corretas, 0);
  const flowSuccess = metrics.reduce((acc, curr) => acc + curr.fluxos_concluidos, 0);
  const fallbacks = metrics.reduce((acc, curr) => acc + curr.fallbacks_acionados, 0);
  const totalIA = metrics.reduce((acc, curr) => acc + (curr.ia_requests || 0), 0);
  const iaRate = totalIA + fallbacks > 0 ? Math.round((totalIA / (totalIA + fallbacks)) * 100) : 0;

  const statCards = [
    { title: 'Total de Mensagens', value: totalMsg, icon: MessageSquare, color: 'text-blue-400', bg: 'bg-blue-400/10' },
    { title: 'Agendamentos (Total)', value: totalAppointments, icon: Calendar, color: 'text-yellow-400', bg: 'bg-yellow-400/10' },
    { title: 'Respostas com Sucesso', value: totalCorrect, icon: CheckCircle, color: 'text-emerald-400', bg: 'bg-emerald-400/10' },
    { title: 'Leads (Dúvidas/Mensagens)', value: flowSuccess, icon: TrendingUp, color: 'text-purple-400', bg: 'bg-purple-400/10' },
    { title: 'Respostas da IA', value: totalIA, icon: Brain, color: 'text-violet-400', bg: 'bg-violet-400/10' },
    { title: 'Fallbacks (Não Mapeados)', value: fallbacks, icon: AlertTriangle, color: 'text-orange-400', bg: 'bg-orange-400/10' },
  ];


  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-[#262626] pb-6">
        <div>
          <h1 className="text-3xl font-bold text-white">Visão Geral</h1>
          <p className="text-neutral-400 mt-1">Acompanhe a performance do seu Whatabotz em tempo real.</p>
        </div>

        {/* Card de Controle de Sistema */}
        <div className="bg-[#0A0A0A] p-4 rounded-2xl border border-[#262626] flex items-center gap-6">
          <div className="flex items-center gap-3 pr-6 border-r border-[#262626]">
             <div className={`p-2 rounded-full ${botStatus.running ? 'bg-emerald-500/20 text-emerald-400 animate-pulse' : 'bg-red-500/20 text-red-400'}`}>
               <Activity className="w-5 h-5" />
             </div>
             <div>
               <p className="text-[10px] uppercase font-bold text-neutral-400 tracking-widest">Status do Bot</p>
               <p className={`text-sm font-bold ${botStatus.running ? 'text-emerald-400' : 'text-red-400'}`}>
                 {botStatus.running ? 'ONLINE' : 'OFFLINE'}
               </p>
             </div>
          </div>
          
          <div className="flex gap-2">
             {!botStatus.running ? (
               <button 
                 onClick={() => handleBotControl('start')}
                 disabled={loadingAction === 'start'}
                 className="p-3 bg-emerald-500 text-secondary rounded-xl hover:scale-105 active:scale-95 transition-all shadow-lg shadow-emerald-500/20 disabled:opacity-50"
                 title="Ligar Bot"
               >
                 {loadingAction === 'start' ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Power className="w-5 h-5" />}
               </button>
             ) : (
               <button 
                 onClick={() => handleBotControl('stop')}
                 disabled={loadingAction === 'stop'}
                 className="p-3 bg-red-500/10 text-red-400 border border-red-500/20 rounded-xl hover:bg-red-500/20 transition-all disabled:opacity-50"
                 title="Desligar Bot"
               >
                 {loadingAction === 'stop' ? <RefreshCw className="w-5 h-5 animate-spin" /> : <PowerOff className="w-5 h-5" />}
               </button>
             )}
             
             <button 
               onClick={() => handleBotControl('restart')}
               disabled={loadingAction === 'restart' || !botStatus.running}
               className="p-3 bg-white/5 text-textMuted border border-white/10 rounded-xl hover:bg-white/10 transition-all disabled:opacity-30"
               title="Reiniciar Bot"
             >
               <RefreshCw className={`w-5 h-5 ${loadingAction === 'restart' ? 'animate-spin' : ''}`} />
             </button>
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {statCards.map((stat, i) => (
          <div key={i} className="bg-[#0A0A0A] p-6 rounded-2xl border border-[#262626]">
            <div className="flex justify-between items-start">
              <div>
                <p className="text-sm font-medium text-neutral-400">{stat.title}</p>
                <h3 className="text-3xl font-bold mt-2 text-white">{stat.value}</h3>
              </div>
              <div className={`p-3 rounded-xl ${stat.bg}`}>
                <stat.icon className={`w-6 h-6 ${stat.color}`} />
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="bg-[#0A0A0A] p-6 rounded-2xl border border-[#262626]">
        <h2 className="text-lg font-semibold mb-6 text-white">Tráfego de Mensagens nos Últimos Dias</h2>
        <div className="h-72 w-full">
          {metrics.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics}>
                <XAxis dataKey="date" stroke="#9ca3af" fontSize={12} tickFormatter={(val) => new Date(val).toLocaleDateString('pt-BR', {day:'2-digit', month:'short'})} />
                <YAxis stroke="#9ca3af" fontSize={12} />
                <Tooltip 
                  cursor={{fill: 'rgba(255,255,255,0.05)'}}
                  contentStyle={{ backgroundColor: '#1a1d24', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px' }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '16px' }} />
                <Bar dataKey="total_mensagens" name="Mensagens" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="ia_requests" name="Respostas IA" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                <Bar dataKey="fallbacks_acionados" name="Fallbacks" fill="#f97316" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-textMuted">Nenhum dado registrado para exibir gráfico.</div>
          )}
        </div>
      </div>
    </div>
  );
}
