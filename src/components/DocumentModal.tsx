import { Download, Printer, X } from 'lucide-react';
import { exportDocumentToPdf, type SilatDocumentRecord } from '../lib/documents.ts';
import { QrCodeBox } from './QrCodeBox.tsx';

interface DocumentModalProps {
  doc: SilatDocumentRecord | null;
  onClose: () => void;
}

export function DocumentModal({ doc, onClose }: DocumentModalProps) {
  if (!doc) return null;

  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(doc.payload_json || '{}') as Record<string, unknown>;
  } catch {
    payload = {};
  }

  const qrValue = String(payload.qrToken || payload.ticketNumber || doc.doc_number);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Document ${doc.doc_number}`}
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl">
        <div className="no-print flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div>
            <p className="text-xs font-mono text-slate-500">{doc.doc_number}</p>
            <h3 className="text-base font-semibold text-slate-900">{doc.title}</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void exportDocumentToPdf(doc)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132D52] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Exporter PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-100 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimer
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer l'aperçu du document"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-8 space-y-6">
          {/* Branded Header */}
          <div className="flex flex-wrap items-start justify-between gap-4 pb-6 border-b-2 border-[#0B1F3A]">
            <div>
              <h2 className="text-xl font-bold text-[#0B1F3A] tracking-tight">SILAT AL DJAZAÏR</h2>
              <p className="text-xs text-slate-600 mt-1">
                Opérateur Touristique National Privé · Siège Mostaganem · 58 Wilayas
              </p>
              <p className="text-xs text-slate-500 font-mono mt-0.5">
                RC 27/00-0481920B26 · NIF 002627048192045
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-500 uppercase tracking-wider">
                {doc.doc_type.replace(/_/g, ' ')}
              </p>
              <p className="text-lg font-mono font-bold text-[#0B1F3A]">{doc.doc_number}</p>
              <p className="text-xs text-slate-500 mt-0.5">
                Émis le {doc.created_at} · Statut : {doc.status}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-start">
            <div className="md:col-span-2 space-y-3">
              <h4 className="text-sm font-semibold text-slate-900">{doc.title}</h4>
              <dl className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-sm">
                {Object.entries(payload).map(([k, v]) => {
                  if (v === null || v === undefined || v === '') return null;
                  return (
                    <div key={k} className="flex justify-between gap-4 px-3 py-2">
                      <dt className="text-slate-500">{k}</dt>
                      <dd className="font-mono text-slate-900 text-right tabular-nums break-all">
                        {String(v)}
                      </dd>
                    </div>
                  );
                })}
                {doc.amount_dzd > 0 && (
                  <div className="flex justify-between gap-4 px-3 py-2.5 bg-slate-50 font-semibold">
                    <dt className="text-slate-900">Montant total</dt>
                    <dd className="font-mono text-[#0B1F3A] tabular-nums">
                      {doc.amount_dzd.toLocaleString('fr-FR')} DA
                    </dd>
                  </div>
                )}
              </dl>
            </div>
            <div className="flex flex-col items-center">
              <QrCodeBox value={qrValue} size={132} label={doc.doc_number} />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 text-[11px] text-slate-500 flex flex-wrap justify-between gap-2">
            <span>Fondateur & Propriétaire : Abdelaaziz Bendjebour</span>
            <span>SILAT CORE · Piste documentaire contrôlée</span>
          </div>
        </div>
      </div>
    </div>
  );
}
