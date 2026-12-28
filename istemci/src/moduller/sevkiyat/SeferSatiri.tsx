// Aracın o günkü seferi (5104 D3): şoför, fabrikadan çıkış saati ve yola çıkış. İş tablosu sayfası ile Günün planı aynı satırı kullanır.
import { useState } from 'react';
import type { Arac, GunPlaniCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { AramaliSecim, Dugme, useBildirim } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { saatMetni as saatOku } from '../../ortak/veri/zaman-metni.ts';
import { aracOnayliMi, idariEngel, seferMetni } from './arac-paneli.ts';
import { bugun, gunAdi, saatMetni } from './bicim.ts';
import { DonusPenceresi } from './DonusPenceresi.tsx';
import { kisaTarih } from './donem.ts';
import { sonucBekleyenler } from './donus.ts';
import { tesisGunu } from './isler.ts';
import { SeferKagidi } from './SeferKagidi.tsx';
import { useGunPlani, useSeferKomutu, useSoforler, useYetki } from './veri.ts';

// satirdaSonuc: durak satırlarında da sonuç düğmesi vardır; birincil olan oradadır.
export function SeferSatiri({ veri, arac, kapali, satirdaSonuc = false }: { veri: GunPlaniCevabi; arac: Arac; kapali: boolean; satirdaSonuc?: boolean }) {
  const yetki = useYetki(), komut = useSeferKomutu(veri.tarih, arac.id), plan = useGunPlani(veri.tarih), { bildir } = useBildirim();
  const rota = veri.rotalar.find((r) => r.aracId === arac.id), onayli = aracOnayliMi(veri, arac.id), yolda = rota?.yolaCikis != null, sofor = rota?.sofor ?? null;
  const yazar = !yolda && (onayli ? yetki.onayla : yetki.planYaz), soforler = useSoforler(veri.tarih, yazar), engelli = kapali || komut.isPending;
  const gonder = (k: Parameters<typeof komut.mutate>[0], olmadi: string, oldu?: string) => {
    komut.mutate(k, { onSuccess: (p) => { if (oldu !== undefined) bildir('tamam', oldu); for (const u of p.uyarilar ?? []) bildir('uyari', u); }, onError: (h) => { bildir('hata', hataIletisi(h, olmadi)); void plan.refetch(); } });
  };
  const yaz = (ek: { soforKisiId?: number | null; cikisSaati?: string | null }) => {
    gonder({ tur: 'sofor', govde: { surum: veri.surum, soforKisiId: sofor?.id ?? null, cikisSaati: rota?.cikisSaati ?? null, ...ek } }, 'Şoför ya da saat yazılamadı');
  };
  const isVar = (rota?.ogeler ?? []).some((o) => 'isId' in o), kalan = rota?.depoBekleyen ?? 0, engeller = rota?.onayEngelleri ?? [];
  const sonuclu = veri.sonuclar.some((s) => s.aracId === arac.id), ileri = veri.tarih > bugun(), ileriNot = `Araç ${gunAdi(veri.tarih)} yola çıkar`;
  const uyari = sofor?.uyari === 'pasif' ? `${sofor.ad} artık pasif${yolda ? '.' : '; başka şoför seçin.'}` : sofor?.uyari === 'yok' ? `${sofor.ad} o gün yok.` : null;
  // Aynı gün dönmüş seferler: iş adları iş tablosundadır, burada kimin ne zaman çıktığı ve sonuç sayısı yeter.
  const oncekiler = veri.oncekiSeferler.filter((s) => s.aracId === arac.id), sefer = seferMetni(rota?.seferNo), dondu = rota?.dondu === true;
  const engel = idariEngel(veri, arac.id), digerEngeller = engeller.filter((e) => e !== `${arac.ad}: ${engel ?? ''}.`), idariUyarilar = [...(engel === null ? [] : [engel]), ...(rota?.idari?.uyarilar ?? [])];
  const hesaplanan = rota?.hesap?.seferler[0]?.cikis;
  const sonSofor = soforler.data?.sonSoforler.find((s) => s.aracId === arac.id)?.kisiId ?? null;
  const secenekler = soforSecenekleri(soforler.data?.soforler ?? [], sofor, sonSofor);
  const [acik, acikYaz] = useState<'kagit' | 'donus' | null>(null), sonucBekler = yetki.isYaz && sonucBekleyenler(veri, arac.id, bugun()).length > 0;

  return (
    <div className="tc-sevkiyat-arac-seferi">
      {oncekiler.map((s) => <small key={s.seferNo} className="tc-sevkiyat-onceki-sefer">{oncekiSeferMetni(s, veri.tarih)}</small>)}
      {sefer !== null && <b>{sefer}</b>}
      {yazar ? (
        <>
          <div className="tc-sevkiyat-arac-sofor">Şoför
            <AramaliSecim etiket={`${arac.ad} şoförü`} secenekler={secenekler} deger={sofor === null ? '' : String(sofor.id)} yerTutucu="Şoför seçin" araYerTutucu="Ad yazın" disabled={engelli}
              {...(!onayli || sofor === null ? { bos: 'Şoför seçin' } : {})} sec={(d) => { yaz({ soforKisiId: d === '' ? null : Number(d) }); }} />
          </div>
          <span className="tc-sevkiyat-arac-cikis"><CikisSaati key={rota?.cikisSaati ?? ''} ad={arac.ad} deger={rota?.cikisSaati ?? ''} engelli={engelli || sonuclu} yaz={(s) => { yaz({ cikisSaati: s }); }} />
          {rota?.cikisSaati != null && <Dugme simge="x" aria-label={`${arac.ad} çıkış saatini boşalt`} title="Boşaltılınca saat hesaplanır" disabled={engelli || sonuclu} onClick={() => { yaz({ cikisSaati: null }); }} />}</span>
          {rota?.cikisSaati == null && <small>{veri.fabrika === null || !veri.haritaVar ? 'Saat hesaplanamıyor, elle yazın' : hesaplanan === undefined ? 'Boşsa hesaplanır' : `Hesaplanan ${saatMetni(hesaplanan)}`}</small>}
        </>
      ) : <span>{sofor === null ? 'Şoför seçilmedi' : sofor.ad}{rota?.cikisSaati == null ? '' : ` · çıkış ${rota.cikisSaati}`}</span>}
      {uyari !== null && <small className="tc-sevkiyat-uyari" data-ton="uyari">{uyari}</small>}
      {!dondu && idariUyarilar.length > 0 && <small className="tc-sevkiyat-uyari" data-ton="uyari">{idariUyarilar.join(' · ')}.{engel !== null && !onayli ? ' Yeni iş verilmez, araç onaylanmaz.' : ''}</small>}
      {yolda && <span role="status">Yola çıktı {cikisMetni(rota.yolaCikis!, veri.tarih)}{rota.yolaCikaran === null ? '' : ` · ${rota.yolaCikaran}`}{dondu ? ' · döndü' : ''}</span>}
      {!onayli && yetki.onayla && isVar && veri.surum !== null && (
        <Dugme simge="check" disabled={engelli || engeller.length > 0} yukleniyor={komut.isPending && komut.variables?.tur === 'onayla'} aria-label={`${arac.ad} aracını onayla`}
          title={engeller.join('\n') || 'Yalnız bu araç kilitlenir, gidecekleri depo işlerine düşer'}
          onClick={() => { gonder({ tur: 'onayla', govde: { surum: veri.surum! } }, 'Onaylanamadı', `${arac.ad} onaylandı; gidecekler depo işlerine düştü.`); }}>Bu aracı onayla</Dugme>
      )}
      {!onayli && yetki.onayla && isVar && digerEngeller.length > 0 && <small className="tc-sevkiyat-onceki-sefer">Onaylanmaz: {digerEngeller.map((e) => e.replace(`${arac.ad}: `, '')).join(' ')}</small>}
      {dondu && veri.onaylandi === null && yetki.planYaz && veri.tarih >= bugun() && (
        <Dugme tur="birincil" simge="plus" disabled={engelli || engel !== null} yukleniyor={komut.isPending && komut.variables?.tur === 'yeni-sefer'} title={engel ?? 'Araç aynı gün yeniden çıkar; bu sefer kayıtta kalır'}
          onClick={() => { gonder({ tur: 'yeni-sefer', govde: { surum: veri.surum! } }, 'Yeni sefer açılamadı', `${arac.ad} için yeni sefer açıldı.`); }}>Yeni sefer</Dugme>
      )}
      {dondu && veri.onaylandi === null && yetki.planYaz && veri.tarih >= bugun() && engel !== null && <small className="tc-sevkiyat-uyari" data-ton="uyari">{engel}. Yeni sefer açılmaz.</small>}
      {sefer !== null && !onayli && !isVar && yetki.planYaz && (
        <Dugme simge="x" disabled={engelli} title="Araç o gün bir daha çıkmayacaksa boş sefer silinir"
          onClick={() => { gonder({ tur: 'yeni-seferi-kaldir', govde: { surum: veri.surum! } }, 'Yeni sefer kaldırılamadı', `${arac.ad} yeni seferi kaldırıldı.`); }}>Yeni seferi kaldır</Dugme>
      )}
      {onayli && veri.onaylandi === null && yetki.onayla && !yolda && (
        <Dugme simge="lock" disabled={engelli} title="Yalnız bu araç yeniden düzenlenir" aria-label={`${arac.ad} onayını kaldır`}
          onClick={() => { gonder({ tur: 'onayi-kaldir', govde: { surum: veri.surum! } }, 'Onay kaldırılamadı', `${arac.ad} onayı kaldırıldı; yeniden düzenlenir.`); }}>Onayı kaldır</Dugme>
      )}
      {onayli && yetki.onayla && isVar && !yolda && (
        <Dugme tur="birincil" simge="truck" disabled={engelli || kalan > 0 || ileri} yukleniyor={komut.isPending && komut.variables?.tur === 'yola-cikti'}
          title={kalan > 0 ? 'Gidecek kalemlerin depo çıkışı yapılınca açılır' : ileri ? ileriNot : 'Şoför, saat ve duraklar artık değişmez'}
          onClick={() => { gonder({ tur: 'yola-cikti', govde: { surum: veri.surum! } }, 'Yola çıkış yazılamadı'); }}>{kalan > 0 ? `${String(kalan)} kalem depodan çıkacak` : 'Yola çıktı'}</Dugme>
      )}
      {onayli && yetki.onayla && isVar && !yolda && ileri && <small>{ileriNot}</small>}
      {sonucBekler && <Dugme tur={satirdaSonuc ? 'ikincil' : 'birincil'} simge="check" disabled={engelli} title="Sefer kâğıdındaki sonuçlar tek pencerede girilir" onClick={() => { acikYaz('donus'); }}>Döndü, sonucu gir</Dugme>}
      {isVar && <Dugme simge="printer" aria-label={`${arac.ad} sefer kâğıdı`} onClick={() => { acikYaz('kagit'); }}>Sefer kâğıdı</Dugme>}
      {yolda && yetki.onayla && (
        <Dugme simge="rotate" disabled={engelli || sonuclu} title={sonuclu ? 'Araçta sonucu girilmiş iş var; önce sonuçlar geri alınır. Malı gelip kapanan işin sonucu geri alınmaz: kalan işlere "Yapılamadı" yazıp yeni sefer açın' : 'Yanlış basıldıysa araç yeniden "yola çıkmadı" olur'}
          onClick={() => { gonder({ tur: 'yola-cikisi-geri-al', govde: { surum: veri.surum! } }, 'Geri alınamadı'); }}>Çıkışı geri al</Dugme>
      )}
      {acik === 'kagit' && <SeferKagidi veri={veri} aracId={arac.id} kapat={() => { acikYaz(null); }} />}
      {acik === 'donus' && <DonusPenceresi tarih={veri.tarih} aracId={arac.id} kapat={() => { acikYaz(null); }} />}
    </div>
  );
}

// Aracın son şoförü en üstte durur; listede olmayan (pasif) seçili şoför adıyla kalır.
function soforSecenekleri(liste: readonly { id: number; ad: string; yok: boolean }[], secili: { id: number; ad: string } | null, sonSofor: number | null) {
  const son = liste.find((k) => k.id === sonSofor);
  const sirali = son === undefined ? liste : [son, ...liste.filter((k) => k !== son)];
  return [...(secili === null || liste.some((k) => k.id === secili.id) ? [] : [{ deger: String(secili.id), baslik: secili.ad }]),
    ...sirali.map((k) => ({ deger: String(k.id), baslik: k.ad, ...(k.yok ? { alt: 'o gün yok' } : k === son ? { alt: 'son şoför' } : {}) }))];
}

// Geç yazılan çıkışın günü plan gününden farklıysa saat tek başına yanıltır; gün de yazılır.
const cikisMetni = (iso: string, planGunu: string): string => (tesisGunu(iso) === planGunu ? saatOku(iso) : `${kisaTarih(tesisGunu(iso))} ${saatOku(iso)}`);
function oncekiSeferMetni(s: GunPlaniCevabi['oncekiSeferler'][number], planGunu: string): string {
  const say = (sonuc: 'tamamlandi' | 'yapilamadi' | null) => s.isler.filter((i) => i.sonuc === sonuc).length, olmayan = say('yapilamadi'), acilan = say(null);
  return [`${String(s.seferNo)}. sefer`, s.sofor, s.yolaCikis === null ? null : cikisMetni(s.yolaCikis, planGunu), `${String(say('tamamlandi'))} iş yapıldı`,
    olmayan > 0 ? `${String(olmayan)} yapılamadı` : null, acilan > 0 ? `${String(acilan)} yeniden açıldı` : null].filter(Boolean).join(' · ');
}

// Saat yazılırken her tuşta istek gitmesin: kutudan çıkınca ya da Enter ile yazılır.
function CikisSaati({ ad, deger, engelli, yaz }: { ad: string; deger: string; engelli: boolean; yaz: (s: string | null) => void }) {
  const [metin, metinYaz] = useState(deger);
  const bitir = () => { if (metin !== '' && metin !== deger) yaz(metin); };
  return (
    <label>Çıkış
      <input className="tc-alan-kutu" type="time" aria-label={`${ad} çıkış saati`} value={metin} disabled={engelli} onChange={(e) => { metinYaz(e.target.value); }} onBlur={bitir}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); bitir(); } }} />
    </label>
  );
}
