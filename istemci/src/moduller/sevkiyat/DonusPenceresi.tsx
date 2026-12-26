// Dönen aracın sonuçları (5104 D5): sefer kâğıdından tek pencerede girilir. Bütün sonuçlar girilince araç "Döndü" olur.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Dugme, DurumKutusu, Girdi, Pencere, useBildirim } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { bugun } from './bicim.ts';
import { gelenler, ILK_SONUC, NEDENLER, sonucBekleyenler, sonucGovdesi, tamamAdi, type Sonuc } from './donus.ts';
import { malVeNo } from './duraklar.ts';
import { ilgiliNo } from './isler.ts';
import { useDonusSonucu, useGunPlani, useIsinKalemleri, useYetki } from './veri.ts';

export function DonusPenceresi({ tarih, aracId, kapat }: { tarih: string; aracId: number; kapat: () => void }) {
  const plan = useGunPlani(tarih), { kalemleri, harita, sorgu } = useIsinKalemleri(tarih), komut = useDonusSonucu(tarih), yetki = useYetki(), { bildir } = useBildirim();
  const [secilen, secilenYaz] = useState<ReadonlyMap<number, Sonuc>>(new Map());
  const [hatalar, hatalarYaz] = useState<ReadonlyMap<number, string>>(new Map());
  // Reddedilen iş yeniden gönderilirken önce yazılanların hatırlatması kaybolmaz: özet bütün kayıtları toplar.
  const [birikmis, birikmisYaz] = useState<ReturnType<typeof gelenler>>({ siparissiz: [], kabulBekleyen: 0 }), [ozet, ozetYaz] = useState<{ kalan: number } | null>(null);
  const veri = plan.data, arac = veri?.araclar.find((a) => a.id === aracId), isler = veri === undefined ? [] : sonucBekleyenler(veri, aracId, bugun());
  const noktalar = new Map((veri?.noktalar ?? []).map((n) => [n.id, n])), sonucu = (id: number) => secilen.get(id) ?? ILK_SONUC;
  const degistir = (id: number, ek: Partial<Sonuc>) => { secilenYaz((o) => new Map(o).set(id, { ...(o.get(id) ?? ILK_SONUC), ...ek })); };
  const yazilacak = isler.flatMap((is) => { const govde = sonucGovdesi(sonucu(is.id), tarih); return govde === null ? [] : [{ is, govde }]; });
  const nedensiz = isler.some((is) => sonucu(is.id).secim === 'baska' && sonucu(is.id).neden.trim() === '');
  const kaydet = async () => {
    const { yazilan, hatali, uyarilar } = await komut.mutateAsync(yazilacak);
    hatalarYaz(new Map(hatali.map((h) => [h.isId, hataIletisi(h.hata, 'Yazılamadı')])));
    for (const u of uyarilar) bildir('uyari', u);
    if (yazilan.length > 0) bildir('tamam', yazilan.length === isler.length ? `${arac?.ad ?? 'Araç'} döndü; sefer kapandı.` : `${String(yazilan.length)} sonuç yazıldı.`);
    const g = gelenler(yazilan, kalemleri), toplam = { siparissiz: [...birikmis.siparissiz, ...g.siparissiz], kabulBekleyen: birikmis.kabulBekleyen + g.kabulBekleyen };
    birikmisYaz(toplam);
    if (hatali.length === 0) bitir(toplam, isler.length - yazilan.length);
  };
  const bitir = (b: typeof birikmis, kalan: number) => { if (b.siparissiz.length > 0 || b.kabulBekleyen > 0) ozetYaz({ kalan }); else kapat(); };
  // Kayıt sürerken kapanan pencere hatırlatmayı gösteremezdi.
  const vazgec = () => { if (!komut.isPending) bitir(birikmis, isler.length); };
  const baslik = `${arac?.ad ?? 'Araç'}: dönüş sonuçları`;
  if (ozet !== null) {
    return (
      <Pencere acik kapat={kapat} baslik={baslik} alt={<Dugme tur="birincil" onClick={kapat}>Tamam</Dugme>}>
        <div className="tc-sevkiyat tc-sevkiyat-donus">
          <p role="status">{ozet.kalan > 0 ? `Yazılanlar kaydedildi; ${String(ozet.kalan)} işin sonucu bekliyor.` : 'Sonuçlar yazıldı.'}</p>
          {birikmis.kabulBekleyen > 0 && <p>Gelen {birikmis.kabulBekleyen} kalem Depo işleri’nde kabul bekliyor; stok kabulle oluşur.</p>}
          {birikmis.siparissiz.length > 0 && <p><b>{birikmis.siparissiz.join(', ')}</b>: stoğa girecekse mal kabulden siparişsiz giriş yapın.{yetki.sahip('stok.giris') && <> <Link className="tc-sevkiyat-baglanti-yazisi" to="/stok/mal-kabul">Mal kabulü aç</Link></>}</p>}
        </div>
      </Pencere>
    );
  }
  return (
    <Pencere acik kapat={vazgec} baslik={baslik}
      alt={<><Dugme disabled={komut.isPending} onClick={vazgec}>Vazgeç</Dugme>{isler.length > 0 && <Dugme tur="birincil" simge="check" disabled={yazilacak.length === 0 || nedensiz || !sorgu.isSuccess} yukleniyor={komut.isPending} onClick={() => { void kaydet(); }}>{yazilacak.length === isler.length ? 'Seferi kapat' : `${String(yazilacak.length)} sonucu kaydet`}</Dugme>}</>}>
      <div className="tc-sevkiyat tc-sevkiyat-donus">
        {plan.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(plan.error, 'Araç alınamadı')} yenile={() => { void plan.refetch(); }} />
          : sorgu.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Malzemeler alınamadı')} yenile={() => { void sorgu.refetch(); }} />
          : veri === undefined || !sorgu.isSuccess ? <DurumKutusu durum="yukleniyor" />
          : isler.length === 0 ? <p>Sonucu girilmemiş iş yok.</p> : (
            <>
              <p className="tc-sevkiyat-ince">Sefer kâğıdından girilir. Yapılamayan iş yeniden araç bekler; depodan çıkmış malı ikinci kez çıkarılmaz.</p>
              <ul>
                {isler.map((is) => {
                  const s = sonucu(is.id), yer = noktalar.get((is.tur === 'alim' ? is.alisNoktasiId : is.birakisNoktasiId) ?? -1)?.ad ?? '?', { mal, no } = malVeNo(is, harita), hata = hatalar.get(is.id), [kalem] = kalemleri(is.id);
                  // Aynı yere aynı parçadan iki iş ancak numarasıyla ayrılır.
                  const numara = no || (kalem === undefined ? null : ilgiliNo(kalem)), ne = [mal, numara].filter(Boolean);
                  return (
                    <li key={is.id}>
                      <span><b>{yer}</b><small>{ne.join(' · ')}</small></span>
                      <select className="tc-alan-kutu" aria-label={`${[yer, ...ne].join(', ')} sonucu`} value={s.secim} disabled={komut.isPending} onChange={(e) => { degistir(is.id, { secim: e.target.value }); }}>
                        <option value="tamam">{tamamAdi(is, kalemleri(is.id))}</option>
                        <optgroup label="Yapılamadı">
                          {NEDENLER.map((n) => <option key={n} value={n}>{n}</option>)}
                          <option value="baska">Başka neden</option>
                        </optgroup>
                        <option value="bekle">Henüz belli değil</option>
                      </select>
                      {s.secim === 'baska' && <Girdi etiket="Neden" required maxLength={400} value={s.neden} onChange={(e) => { degistir(is.id, { neden: e.target.value }); }} />}
                      {hata !== undefined && <p role="alert" className="tc-sevkiyat-hata">{hata}</p>}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
      </div>
    </Pencere>
  );
}
