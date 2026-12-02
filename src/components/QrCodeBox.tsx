import { useEffect, useState } from 'react';
import { generateQrDataUrl } from '../lib/documents.ts';

interface QrCodeBoxProps {
  value: string;
  size?: number;
  label?: string;
}

export function QrCodeBox({ value, size = 140, label }: QrCodeBoxProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let mounted = true;
    generateQrDataUrl(value)
      .then((url) => {
        if (mounted) setDataUrl(url);
      })
      .catch(() => {
        if (mounted) setDataUrl('');
      });
    return () => {
      mounted = false;
    };
  }, [value]);

  return (
    <div className="inline-flex flex-col items-center gap-1.5 bg-white p-2.5 border border-slate-200 rounded-lg">
      {dataUrl ? (
        <img
          src={dataUrl}
          alt={label || `QR code ${value}`}
          width={size}
          height={size}
          className="block"
        />
      ) : (
        <div
          style={{ width: size, height: size }}
          className="bg-slate-100 flex items-center justify-center text-xs text-slate-500 font-mono"
        >
          QR...
        </div>
      )}
      <span className="font-mono text-[11px] text-slate-700 tracking-tight break-all max-w-[180px] text-center">
        {value}
      </span>
    </div>
  );
}
