import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { FileText } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { exportDocumentToPdf, type SilatDocumentRecord } from '../../lib/documents.ts';
import { formatDzd } from '../../shared/wilayas.ts';
import { DocumentModal } from '../DocumentModal.tsx';

export function DocumentsView({ initialFilter = '' }: { initialFilter?: string }) {
  const [docs, setDocs] = useState<SilatDocumentRecord[]>([]);
  const [quotes, setQuotes] = useState<Record<string, unknown>[]>([]);
  const [clients, setClients] = useState<Record<string, unknown>[]>([]);
  const [offers, setOffers] = useState<Record<string, unknown>[]>([]);
  const [filterType, setFilterType] = useState(initialFilter);
  const [selectedDoc, setSelectedDoc] = useState<SilatDocumentRecord | null>(null);
  const [qClientId, setQClientId] = useState('');
  const [qOfferId, setQOfferId] = useState('');
  const [qQty, setQQty] = useState('1');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setFilterType(initialFilter);
  }, [initialFilter]);

  const loadDocs = useCallback(async () => {
    const qs = filterType ? `?type=${encodeURIComponent(filterType)}` : '';
    const [d, q, cl, of] = await Promise.all([
      apiFetch<{ documents: SilatDocumentRecord[] }>(`/api/core/documents${qs}`),
      apiFetch<{ quotes: Record<string, unknown>[] }>('/api/core/quotes'),
      apiFetch<{ clients: Record<string, unknown>[] }>('/api/core/clients'),
      apiFetch<{ offers: Record<string, unknown>[] }>('/api/core/offers'),
    ]);
    setDocs(d.documents);
    setQuotes(q.quotes);
    setClients(cl.clients);
    setOffers(of.offers);
    if (!qClientId && cl.clients[0]) setQClientId(String(cl.clients[0].id));
    if (!qOfferId && of.offers[0]) setQOfferId(String(of.offers[0].id));
  }, [filterType, qClientId, qOfferId]);

  useEffect(() => {
    void loadDocs();
  }, [loadDocs]);

  async function handleCreateQuote(e: FormEvent) {
    e.preventDefault();
    setNotice('');
    const res = await apiFetch<{ reference: string }>('/api/core/quotes', {
      method: 'POST',
      body: JSON.stringify({
        clientId: Number(qClientId),
        offerId: Number(qOfferId),
        quantity: Number(qQty),
      }),
    });
    setNotice(`Devis ${res.reference} émis et archivé.`);
    await loadDocs();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">Facturation, Devis & Gestion Documentaire</h2>
          <p className="text-xs text-slate-500 mt-1">
            Numérotation unique contrôlée SILAT AL DJAZAÏR · Export PDF et impression directe
          </p>
        </div>
        <select
          aria-label="Filtrer par type de document"
          value={filterType}
          onChange={(e) => setFilterType(e.target.value)}
          className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
        >
          <option value="">Tous les documents</option>
          <option value="FACTURE_CLIENT">Factures clients</option>
          <option value="DEVIS">Devis</option>
          <option value="RECU_ENCAISSEMENT">Reçus d’encaissement</option>
          <option value="JUSTIFICATIF_RECHARGE">Justificatifs de recharge</option>
          <option value="BILLET_TOURISTIQUE">Billets touristiques</option>
          <option value="BON_PRESTATION">Bons de prestation</option>
          <option value="BON_RESERVATION">Bons de réservation</option>
          <option value="BORDEREAU_REGLEMENT">Bordereaux de règlement prestataire</option>
          <option value="RAPPORT_CAISSE">Rapports de caisse</option>
          <option value="CONVENTION">Conventions</option>
        </select>
      </div>

      {notice && <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">{notice}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form onSubmit={handleCreateQuote} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#0B1F3A]">Émettre un devis client</h3>
          <select
            value={qClientId}
            onChange={(e) => setQClientId(e.target.value)}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            {clients.map((c) => (
              <option key={String(c.id)} value={String(c.id)}>{String(c.full_name)}</option>
            ))}
          </select>
          <select
            value={qOfferId}
            onChange={(e) => setQOfferId(e.target.value)}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            {offers.map((o) => (
              <option key={String(o.id)} value={String(o.id)}>{String(o.title)} — {formatDzd(Number(o.price_dzd))}</option>
            ))}
          </select>
          <input
            type="number"
            min={1}
            value={qQty}
            onChange={(e) => setQQty(e.target.value)}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
          />
          <button type="submit" className="w-full py-2 px-4 bg-[#0B1F3A] text-white text-xs font-medium rounded-lg">
            Générer le devis numéroté
          </button>

          {quotes.length > 0 && (
            <div className="pt-3 border-t border-slate-200 space-y-1.5 text-xs">
              <p className="font-semibold text-slate-700">Derniers devis ({quotes.length})</p>
              {quotes.slice(0, 4).map((q) => (
                <div key={String(q.id)} className="flex justify-between text-slate-600">
                  <span className="font-mono">{String(q.reference)}</span>
                  <span className="font-mono tabular-nums">{formatDzd(Number(q.total_dzd))}</span>
                </div>
              ))}
            </div>
          )}
        </form>

        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3">Numéro</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3">Intitulé</th>
                <th className="py-2.5 px-3 text-right">Montant</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {docs.length ? (
                docs.map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono text-[#0B1F3A]">{doc.doc_number}</td>
                    <td className="py-2.5 px-3 text-slate-600">{doc.doc_type.replace(/_/g, ' ')}</td>
                    <td className="py-2.5 px-3 font-medium">{doc.title}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {doc.amount_dzd > 0 ? formatDzd(doc.amount_dzd) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedDoc(doc)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#0B1F3A] underline"
                      >
                        <FileText className="w-3 h-3" />
                        Aperçu
                      </button>
                      <button
                        type="button"
                        onClick={() => void exportDocumentToPdf(doc)}
                        className="text-xs font-medium text-[#B8860B] underline"
                      >
                        PDF
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Aucun document enregistré pour ce filtre.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <DocumentModal doc={selectedDoc} onClose={() => setSelectedDoc(null)} />
    </div>
  );
}
