import type { OnaySatiri } from '#paylasilan/sozlesme/bildirim-onaylar.ts';
import { kisaParca, type KisaTarif } from '../../ortak/arayuz/index.ts';
import { kisaAnMetni } from '../../ortak/veri/zaman-metni.ts';
import { KendiRozeti } from './Onaylar.tsx';

// Bekleyen onaylar, telefonda kısa kayıt (5238): bütün bilgi görünür, "Ayrıntı" yoktur; kayda basınca onay ekranı açılır.
export const kisaOnay: KisaTarif<OnaySatiri> = (s, sutun) => ({
  baslik: kisaParca(s.baslik, 'kayit'),
  // Satırı açan sütunun oku rozetin yanındadır.
  rozet: kisaParca(sutun('bekliyor').icerik, 'bekliyor', 'git'),
  ok: s.yol !== null,
  alt: [sutun('modul'), kisaParca(<time dateTime={s.geldi}>{kisaAnMetni(s.geldi)}</time>, 'geldi')],
  satirlar: [[kisaParca(s.metin)], [kisaParca(s.kendiGonderdi === null ? null : <KendiRozeti kendi={s.kendiGonderdi} />)]],
});
