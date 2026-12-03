import type { SahteKopru } from './sahte-kopru.ts';

// 4172-6: yardımcının belge içeriği ucu gibi (EkBelgeIcerigi.cs): GET /api/Document/{tur}/{ref}; bilinmeyen tür 400, olmayan kayıt 404.
// Belgeler `belgeler`den (tür + kayıt numarası) okunur; yalnız GET.
export interface SahteBelgeIcerigi {
  belgeler: Record<string, unknown>[];
}

export function sahteBelgeIcerigiKur(s: SahteKopru): SahteBelgeIcerigi {
  const t: SahteBelgeIcerigi = { belgeler: [] };
  s.ekUclar.push((i, yanit) => {
    const m = /^\/api\/Document\/([a-z-]+)\/([0-9]+)$/.exec(i.yol);
    if (!m || i.yontem !== 'GET') return false;
    if (!['talep', 'irsaliye', 'fatura', 'satis-siparisi', 'satin-alma-siparisi', 'teklif'].includes(m[1] ?? '')) {
      yanit(400, { success: false, logicalRef: 0, error: 'tür talep, irsaliye ya da fatura olmalı', validate: null });
      return true;
    }
    const b = t.belgeler.find((x) => x['type'] === m[1] && x['logicalRef'] === Number(m[2]));
    if (!b) yanit(404, { success: false, logicalRef: 0, error: 'Belge bulunamadı', validate: null });
    else yanit(200, b);
    return true;
  });
  return t;
}
