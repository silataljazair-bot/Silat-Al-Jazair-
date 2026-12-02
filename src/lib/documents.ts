import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';

export interface SilatDocumentRecord {
  id: number;
  doc_number: string;
  doc_type: string;
  title: string;
  entity_type: string;
  entity_id: number;
  amount_dzd: number;
  status: string;
  payload_json: string;
  created_at: string;
}

export async function generateQrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    width: 240,
    margin: 2,
    color: {
      dark: '#0B1F3A',
      light: '#FFFFFF',
    },
  });
}

export async function exportDocumentToPdf(docRecord: SilatDocumentRecord): Promise<void> {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(docRecord.payload_json || '{}') as Record<string, unknown>;
  } catch {
    payload = {};
  }

  // Navy header band
  pdf.setFillColor(11, 31, 58);
  pdf.rect(0, 0, 595, 92, 'F');
  pdf.setFillColor(184, 134, 11);
  pdf.rect(0, 92, 595, 3, 'F');

  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.text('SILAT AL DJAZAÏR', 40, 40);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.text('Opérateur Touristique National Privé · Siège Mostaganem · 58 Wilayas', 40, 58);
  pdf.text('RC 27/00-0481920B26 · NIF 002627048192045 · Fondateur : Abdelaaziz Bendjebour', 40, 72);

  // Document reference block
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.text(docRecord.doc_type.replace(/_/g, ' '), 40, 132);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.text(`Numéro : ${docRecord.doc_number}`, 40, 152);
  pdf.text(`Date d'émission : ${docRecord.created_at}`, 40, 168);
  pdf.text(`Statut : ${docRecord.status}`, 40, 184);
  pdf.text(`Objet : ${docRecord.title}`, 40, 200);

  if (docRecord.amount_dzd > 0) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.text(`Montant : ${docRecord.amount_dzd.toLocaleString('fr-FR')} DA`, 400, 152);
  }

  // Divider
  pdf.setDrawColor(203, 213, 225);
  pdf.line(40, 218, 555, 218);

  // Payload structured lines
  let y = 242;
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  const labelMap: Record<string, string> = {
    docNumber: 'Référence document',
    saleRef: 'Référence vente',
    ticketNumber: 'Numéro de billet',
    qrToken: 'Jeton QR sécurisé',
    clientName: 'Client',
    clientCode: 'Code client',
    providerName: 'Prestataire partenaire',
    providerCode: 'Code prestataire',
    offerTitle: 'Prestation touristique',
    quantity: 'Quantité',
    unitPriceDzd: 'Tarif unitaire (DA)',
    grossAmountDzd: 'Montant brut (DA)',
    commissionDzd: 'Commission SILAT (DA)',
    providerNetDzd: 'Net dû au prestataire (DA)',
    paymentChannel: 'Canal de règlement',
    paymentMethod: 'Mode de paiement',
    proofRef: 'Référence preuve / justificatif',
    source: 'Origine recharge',
    unitsCredited: 'Unités créditées',
    newBalance: 'Nouveau solde unités',
    validUntil: 'Valable jusqu’au',
    settlementRef: 'Référence règlement',
    remainingDebtDzd: 'Solde dette restant (DA)',
    rib: 'RIB Prestataire',
  };

  for (const [k, v] of Object.entries(payload)) {
    if (v === null || v === undefined || v === '') continue;
    const label = labelMap[k] || k;
    pdf.setFont('helvetica', 'bold');
    pdf.text(`${label} :`, 40, y);
    pdf.setFont('helvetica', 'normal');
    pdf.text(String(v), 210, y);
    y += 20;
    if (y > 700) break;
  }

  // Embed QR if ticket or qrToken exists
  const qrText = String(payload.qrToken || payload.ticketNumber || docRecord.doc_number);
  const qrDataUrl = await generateQrDataUrl(qrText);
  pdf.addImage(qrDataUrl, 'PNG', 430, 235, 115, 115);

  pdf.setDrawColor(203, 213, 225);
  pdf.line(40, 770, 555, 770);
  pdf.setFontSize(8.5);
  pdf.setTextColor(100, 116, 139);
  pdf.text(
    'Document généré par SILAT CORE — Système d’exploitation interne SILAT AL DJAZAÏR. Toute modification non autorisée est invalide.',
    40,
    788
  );

  pdf.save(`${docRecord.doc_number}.pdf`);
}

export function exportRowsToCsv(filename: string, rows: Record<string, unknown>[]): void {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const csvLines = [
    headers.join(';'),
    ...rows.map((r) =>
      headers
        .map((h) => `"${String(r[h] ?? '').replace(/"/g, '""')}"`)
        .join(';')
    ),
  ];
  const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
