import { Construction } from 'lucide-react';

export default function Flows() {
  return (
    <div className="h-full flex flex-col items-center justify-center text-center space-y-4 animate-in fade-in duration-500">
      <div className="w-20 h-20 bg-primary/10 rounded-full flex items-center justify-center mb-4">
        <Construction className="w-10 h-10 text-primary" />
      </div>
      <h1 className="text-3xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-emerald-400 to-teal-200">
        Construtor Visual de Fluxos
      </h1>
      <p className="text-textMuted max-w-md">
        Nesta seção você poderá criar e editar as mensagens e etapas dos funis do WhatsApp utilizando uma interface de arrastar e soltar (em breve na v2).
      </p>
    </div>
  );
}
