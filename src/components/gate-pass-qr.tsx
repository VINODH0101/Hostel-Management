"use client";

import * as React from "react";
import QRCode from "qrcode";

export function GatePassQr({ passCode, id }: { passCode: string; id: string }) {
  const [src, setSrc] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    QRCode.toDataURL(JSON.stringify({ passCode, id }), {
      width: 112,
      margin: 1,
    })
      .then((url) => {
        if (active) setSrc(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [passCode, id]);

  if (!src) return null;

  return (
    <div className="shrink-0 rounded-lg border bg-white p-1.5 shadow-xs">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={`QR code for pass ${passCode}`}
        width={84}
        height={84}
        className="h-20 w-20 block"
      />
    </div>
  );
}
