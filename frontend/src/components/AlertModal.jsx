import { X } from 'lucide-react';

/**
 * Reusable modal component used for access warnings.
 * Props:
 *  - title: string – modal header
 *  - message: string – body text (can contain JSX)
 *  - onClose: () => void – called when the user dismisses the modal
 */
export default function AlertModal({ title, message, onClose }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-300">
      <div className="glass-panel w-full max-w-md p-8 rounded-3xl border border-white/10 shadow-2xl space-y-6 animate-in zoom-in-95 duration-200">
        <div className="flex justify-between items-start">
          <h3 className="text-xl font-bold text-white">{title}</h3>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full text-textMuted">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="text-sm text-textMuted">{message}</div>
        <div className="flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-primary text-secondary rounded-xl font-bold hover:bg-primary/80 transition"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}

