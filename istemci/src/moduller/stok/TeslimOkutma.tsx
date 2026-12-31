import type { OkutCozCevabi, TeslimAlGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, Rozet } from '../../ortak/arayuz/index.ts';
import { FasonIsleri } from './FasonIsleri.tsx';
import { okutulanFasonIsleri } from './fason-isi-kurallar.ts';
import { teslimOkutIletisi } from './okut-akisi.ts';
import { useKontrol } from './kontrol.tsx';
import { korumaliPost, useStokKomutu } from './ortak.tsx';
import { usePaneldenGit } from './panelden-git.ts';
import { GelenTeslim, teslimAlIsi } from './sepet-satirlari.tsx';
import { TeslimSatiri } from './TeslimSatiri.tsx';

// 4404 D4 (A2): malzeme etiketi okutulunca. Alan istasyon tek dokunuşla alır ("Teslim al, 40"), eksik gelirse miktarı yazar ya da reddeder;
// alınca ya da reddedince sonuç kapanır. Öteki durumlarda (gönderen, başka istasyon, eski etiket) yalnız bilgi.
// 4475 D4 (kart a, 2A ve 4): ortak malzeme etiketi refakat kartı gibi işi odaklar ve açar, başlatmaz (2928 a): emirli yoldaki etikette üstte
// büyük "Teslim al ve işi aç · OP n" (teslimi gönderilen miktarla alır, emri terminalde açar); alınmış etikette "İşi aç" ya da "İşe git".
// 4666: adıma bağlanmamış teslimde iş açılmaz; yalnız teslim al (aşağıdaki satır).
export function TeslimOkutmaSonucu({ c, salt, kapat }: { c: Extract<OkutCozCevabi, { tur: 'teslim' }>; salt: boolean; kapat: () => void }) {
  const t = c.teslim;
  const eski = c.eylem === 'kapandi';
  const git = usePaneldenGit();
  const isiAc = () => { if (t.uretimEmriId !== null) git(`/uretim-terminali?emir=${String(t.uretimEmriId)}`); };
  const alVeAc = useStokKomutu((g: TeslimAlGovdesi) => korumaliPost(`/stok/teslimler/${String(t.id)}/teslim-al`, g), `${t.no} teslim alındı; iş açılıyor.`, () => { kapat(); isiAc(); });
  const kontrol = useKontrol({ baslik: 'Teslim alıyor musunuz?', dugme: 'Teslim al ve işi aç', isler: [teslimAlIsi(t, t.miktar, (g) => alVeAc.komut.mutateAsync(g))] });
  const adimMetni = `${c.adim ? `OP ${String(c.adim.opNo)} · ` : ''}${t.hedef.ad ?? t.hedef.kod}`;
  const emirli = t.uretimEmriId !== null && !salt;
  return (
    <section className="tc-stok-is tc-stok-okut-sonuc" aria-label="Okutma sonucu">
      <div className="tc-stok-form">
        <div className="tc-stok-okut-sonuc-bas">
          <Rozet ton={eski ? 'uyari' : 'tamam'}>Malzeme etiketi</Rozet>
          <strong>{t.malzemeAd ?? `Malzeme #${t.malzemeId}`}</strong>
          <span className="tc-stok-mono">{t.no}</span>
          <Dugme simge="x" aria-label="Okutma sonucunu kapat" onClick={kapat} />
        </div>
        <p className={eski ? 'tc-stok-bilgi tc-stok-bilgi-uyari' : 'tc-stok-bilgi'} role="status">{teslimOkutIletisi(c)}</p>
        {emirli && c.adim && c.eylem === 'teslim-al' && (
          <>
            <Dugme tur="birincil" simge="next" boyut="ana" yukleniyor={alVeAc.komut.isPending} onClick={() => kontrol.sor()}>
              Teslim al ve işi aç · {adimMetni}
            </Dugme>
            <span className="tc-stok-not">İş terminalde açılır, başlatılmaz. Yalnız teslim almak, sayıyı düzeltmek ya da reddetmek için aşağıdaki düğmeler.</span>
          </>
        )}
        {emirli && (c.eylem === 'isi-ac' || c.eylem === 'ise-git') && (
          <Dugme tur="birincil" simge={c.eylem === 'ise-git' ? 'next' : 'play'} boyut="ana" onClick={() => { kapat(); isiAc(); }}>
            {c.eylem === 'ise-git' ? 'İşe git' : 'İşi aç'} · {adimMetni}
          </Dugme>
        )}
        <FasonIsleri isler={okutulanFasonIsleri(c)} salt={salt} kod={c.kod} />
        <ul className="tc-stok-isler tc-stok-teslim-liste" aria-label="Malzeme etiketinin teslimi">
          {c.eylem === 'teslim-al' && !salt ? <GelenTeslim t={t} bitti={kapat} /> : <TeslimSatiri t={t} />}
        </ul>
        {kontrol.pencere}
        {alVeAc.onayPenceresi}
      </div>
    </section>
  );
}
