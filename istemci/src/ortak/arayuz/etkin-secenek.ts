import { useState } from 'react';

// Açılır listede Enter'ın yazacağı satır. Sırayla değil kimliğiyle tutulur: açıkken gelen cevap listeyi kaydırınca işaret başka kayda geçerdi.
// İşaretli satır listeden düşerse hiçbiri işaretli kalmaz (`sira` -1) ve Enter bir şey yazmaz; ok tuşu baştan başlar.
// `hazir`: liste açık ve yazılan aramanın cevabıdır; değilken (eski aramanın satırları dururken) hiçbir satır işaretlenmez.
// `ilk`: listede varsa ilk işaretlenecek satır (seçili kayıt); yoksa en üstteki.
export function useEtkinSecenek(anahtarlar: readonly string[], hazir: boolean, ilk: string | null = null) {
  const [etkin, etkinYaz] = useState<string | null>(null);
  if (hazir && etkin === null && anahtarlar.length > 0) etkinYaz(ilk !== null && anahtarlar.includes(ilk) ? ilk : anahtarlar[0]!);
  const sira = hazir && etkin !== null ? anahtarlar.indexOf(etkin) : -1;
  return {
    sira,
    // Liste değişince (arama, sayfa, kapanış) işaret yeniden seçilir.
    sifirla: () => { etkinYaz(null); },
    isaretle: (anahtar: string) => { if (hazir) etkinYaz(anahtar); },
    gez: (yon: 1 | -1) => {
      if (hazir && anahtarlar.length > 0) etkinYaz(anahtarlar[Math.min(Math.max(sira + yon, 0), anahtarlar.length - 1)]!);
    },
  };
}
