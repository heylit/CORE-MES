import { json } from 'node:stream/consumers';
import { z } from 'zod';
import { modulBasinaUclar } from '#cekirdek/uygulama.ts';
import { kabulAsimiAyrintisi } from '#paylasilan/sozlesme/stok.ts';

// Gösterimin örnek cevapları ve gönderdiği gövdeler sunucunun şemalarına uyuyor mu. Girdi: stdin'de kayıt dizisi; çıktı: kusur dizisi.
export interface GosterimCevabi { yontem: string; yol: string; govde?: unknown; cevap?: unknown; ret?: boolean }

// Örnekte geçen retler: ekranın soruya çevirdiği ayrıntı sunucununkiyle aynı biçimde olmalı.
const RET = z.object({ kod: z.literal('ONAY_GEREKLI'), mesaj: z.string().min(1), ayrinti: kabulAsimiAyrintisi });

async function semaKusurlari(kayit: readonly GosterimCevabi[]): Promise<string[]> {
  const uclar = (await modulBasinaUclar()).flatMap((m) => m.uclar);
  const uygun = (kalip: string, yol: string): boolean => {
    const a = kalip.split('/'), b = yol.split('/');
    return a.length === b.length && a.every((p, i) => p.startsWith(':') ? b[i] !== '' : p === b[i]);
  };
  const kusur = new Set<string>();
  for (const k of kayit) {
    // Düz yazılı yol parametreliden önce gelir.
    const uc = uclar.filter((u) => u.yontem === k.yontem && uygun(u.yol, k.yol)).sort((x, y) => x.yol.split(':').length - y.yol.split(':').length)[0];
    const ad = `${k.yontem} ${k.yol}`;
    if (uc === undefined) { kusur.add(`${ad}: sunucuda böyle uç yok`); continue; }
    if (k.cevap === undefined) { kusur.add(`${ad}: örnekte yok`); continue; }
    const cevap = (k.ret === true ? RET : uc.cevap).safeParse(k.cevap);
    if (!cevap.success) kusur.add(`${ad} cevabı: ${cevap.error.issues.slice(0, 3).map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
    const govde = uc.govde?.safeParse(k.govde ?? {});
    if (govde?.success === false) kusur.add(`${ad} gövdesi: ${govde.error.issues.slice(0, 3).map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  }
  return [...kusur];
}

process.stdout.write(JSON.stringify(await semaKusurlari(await json(process.stdin) as GosterimCevabi[])));
