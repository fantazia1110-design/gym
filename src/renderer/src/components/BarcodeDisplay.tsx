import { useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';

export function BarcodeDisplay({ value, alt, height = 84, lineColor = 'black', background = 'white' }: { value: string; alt: string; height?: number; lineColor?: string; background?: string }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!svgRef.current) return;
    try {
      JsBarcode(svgRef.current, value, { format: 'CODE128', displayValue: false, margin: 8, height, background, lineColor });
      setError(false);
    } catch {
      setError(true);
    }
  }, [background, height, lineColor, value]);
  if (error) return <div role="alert" className="rounded-lg border border-[var(--gym-danger)] p-3 text-sm">{alt}: barcode could not be generated.</div>;
  return <div role="img" aria-label={alt} className="mx-auto max-w-full text-center">
    <svg ref={svgRef} aria-hidden="true" className="mx-auto h-auto max-w-full" />
    <div dir="ltr" className="font-mono text-[0.6875rem] tracking-widest">{value}</div>
  </div>;
}
