// Sevkiyat işleri sayfasının üst bölümü (5104 D2): günün haritası ve araçları. Araca basınca durakları açılır, haritada yere basınca işleri.
import { useMemo, useState } from 'react';
import type { SevkiyatIsi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Dugme, DurumKutusu, OnayPenceresi, Rozet, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import type { Konum } from '../../ortak/harita/Harita.tsx';
import { useHarita } from '../../ortak/harita/veri.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { AracRotasi } from './AracRotasi.tsx';
import { aracBekler, aracOnayliMi, aracOzeti, aracRenkleri, aracYukKisa, dagitmaKapali, gununAraclari, haritaKatmani, hepsiOnayliMi, ilkHarfiBuyuk, kapaliAraclar, onaysizDolular, paketteki, seferMetni, YOLDAKI_VAR, yoldakiVar, yukuBilinmeyenMetni } from './arac-paneli.ts';
import { rotaKilometresi, saatMetni } from './bicim.ts';
import { HaritaPaneli } from './HaritaPaneli.tsx';
import { durumRozeti, gununIsi, isTuru, parcaAdi } from './isler.ts';
import { araDonusEkle, bekleyeneAl, isiTasi, kilitDegistir, ogeyiSil, ogeyiTasi, plandakiRotalar, yukuBilinmeyenler, type Rotalar } from './rota-duzeni.ts';
import { isKalemleri } from './TetikDugmesi.tsx';
import { SeferSatiri } from './SeferSatiri.tsx';
import { useAracaVer, useDurakPaletiYaziliyor, useGunPlani, usePlanKomutu, useYetki } from './veri.ts';

export interface PanelSecimi { aracId: number | null; noktaId: number | null; ad?: string }
const bos = () => undefined;

export function HaritaVeAraclar({ tarih, bugun, satirlar, secim, secimYaz, haritaAcik, ver }: {
  tarih: string; bugun: string; satirlar: readonly SevkiyatIsi[]; secim: PanelSecimi; secimYaz: (s: PanelSecimi) => void; haritaAcik: boolean;
  // Pencereyi açar: seçilen işler araca verilir ya da dağıtılır.
  ver: (isler: readonly SevkiyatIsi[]) => void;
}) {
  const plan = useGunPlani(tarih), komut = usePlanKomutu(tarih), dagitim = useAracaVer(), yetki = useYetki(), { bildir } = useBildirim();
  const paletYaziliyor = useDurakPaletiYaziliyor(), harita = useHarita();
  const [onaySoru, onaySoruYaz] = useState(false);
  const veri = plan.data;
  const isler = useMemo(() => new Map((veri?.isler ?? []).map((i) => [i.id, i])), [veri]);
  const noktalar = useMemo(() => new Map((veri?.noktalar ?? []).map((n) => [n.id, n])), [veri]);
  const katman = useMemo(() => (veri ? haritaKatmani(satirlar, veri, secim) : null), [satirlar, veri, secim]);
  const kalemler = useMemo(() => isKalemleri([...satirlar]), [satirlar]);
  const sinir = harita.data?.sinir;
  const sigdirma = useMemo(() => {
    if (!veri || !katman) return null;
    const cizgi = secim.aracId === null ? [] : paketteki(veri.rotalar.find((r) => r.aracId === secim.aracId)?.hesap?.cizgi.flat() ?? [], sinir);
    const f = veri.fabrika, l: Konum[] = cizgi.length > 0 ? cizgi : paketteki([...(f ? [[f.boylam, f.enlem] as Konum] : []), ...katman.isaretler.map((i): Konum => [i.boylam, i.enlem])], sinir);
    return l.length > 0 ? { anahtar: `${tarih}|${String(secim.aracId)}|${String(l.length)}`, noktalar: l } : null;
  }, [veri, katman, secim.aracId, tarih, sinir]);

  if (plan.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(plan.error, 'Araçlar alınamadı')} yenile={() => void plan.refetch()} />;
  if (veri === undefined || katman === null) return <div className="tc-si-ust"><DurumKutusu durum="yukleniyor" /></div>;

  // Eski düzende bütün günü birlikte onaylanmış plan: onayı yine birlikte kalkar, iş eklenmez.
  const gunKilitli = veri.onaylandi !== null, onaysizlar = onaysizDolular(veri), renkler = aracRenkleri(veri), rotalar = plandakiRotalar(veri);
  const duzenlenebilir = yetki.planYaz && !gunKilitli && !komut.isPending && !dagitim.calisiyor && !paletYaziliyor;
  const bekleyen = satirlar.filter((r) => gununIsi(r, tarih, bugun) && aracBekler(r, yetki.isYaz));
  const kaydet = (y: Rotalar) => { komut.mutate({ tur: 'kaydet', govde: { amac: veri.amac, rotalar: y, surum: veri.surum } }, { onError: (h) => { bildir('hata', hataIletisi(h, 'Araç değiştirilemedi')); void plan.refetch(); } }); };
  const onayDegistir = (tur: 'onayla' | 'onayi-kaldir') => {
    onaySoruYaz(false);
    if (veri.surum === null) return;
    komut.mutate({ tur, govde: { surum: veri.surum } }, {
      onSuccess: (p) => { bildir('tamam', tur === 'onayla' ? 'Araçlar onaylandı; gidecekler depo işlerine düştü.' : 'Onay kaldırıldı; araçlar yeniden düzenlenir.'); for (const u of p.uyarilar ?? []) bildir('uyari', u); },
      onError: (h) => { bildir('hata', hataIletisi(h, tur === 'onayla' ? 'Onaylanamadı' : 'Onay kaldırılamadı')); void plan.refetch(); },
    });
  };
  const dagit = async () => {
    try {
      const p = await dagitim.gonder(tarih, bekleyen, null, veri);
      if (p === null) return;
      const kalan = p.yerlesemeyen.length;
      bildir(kalan > 0 ? 'uyari' : 'tamam', `${String(bekleyen.length - kalan)} iş araçlara dağıtıldı.${kalan > 0 ? ` ${String(kalan)} iş yerleşemedi (${[...new Set(p.yerlesemeyen.map((x) => x.neden))].join(', ')}); aracını siz seçin.` : ''}`);
      for (const u of p.uyarilar ?? []) bildir('uyari', u);
    } catch (h) { bildir('hata', hataIletisi(h, 'Dağıtılamadı')); void plan.refetch(); }
  };
  const yerIsleri = secim.noktaId === null ? [] : satirlar.filter((r) => r.yer?.noktaId === secim.noktaId && r.tasima !== 'firma');
  const verilecek = yerIsleri.filter((r) => aracBekler(r, yetki.isYaz)), bilinmeyen = yukuBilinmeyenler(onaysizlar, (id) => isler.get(id));
  const yerSec = (id: number | null) => { secimYaz({ aracId: null, noktaId: id, ad: id === null ? undefined : noktalar.get(id)?.ad }); };
  // Boş araç yer kaplamasın ki iş tablosu ilk ekranda görünsün; açılan boş araç kendi kutusuna geçer.
  const bosAraclar = veri.araclar.filter((a) => a.id !== secim.aracId && aracOzeti(veri, a.id).is === 0), gosterilen = veri.araclar.filter((a) => !bosAraclar.includes(a));
  const doluSayisi = veri.rotalar.filter((r) => r.ogeler.length > 0).length;
  const kapali = kapaliAraclar(veri);
  const gun = gununAraclari(tarih, bugun), dagitmaYok = dagitmaKapali(veri);

  return (
    <section className="tc-si-ust" data-haritasiz={haritaAcik ? undefined : ''} aria-label="Harita ve araçlar">
      {haritaAcik && (
        <div className="tc-si-harita">
          <HaritaPaneli tarih={tarih} dakika={480} trafikAcikBaslar={false} cizgiler={katman.cizgiler} isaretler={katman.isaretler} sigdirma={sigdirma}
            noktalar={veri.noktalar.filter((n) => n.aktif && n.tur !== 'fabrika')} fabrika={veri.fabrika}
            onIsaret={(k) => { const id = Number(k.split('|')[0]); yerSec(id === secim.noktaId ? null : id); }} onNokta={yerSec} />
          {secim.noktaId !== null && (
            <div className="tc-si-yer" role="status">
              <header><b>{noktalar.get(secim.noktaId)?.ad ?? 'Seçilen yer'}</b><Dugme simge="x" aria-label="Yeri kapat" onClick={() => { secimYaz({ aracId: null, noktaId: null }); }} /></header>
              {yerIsleri.length === 0 ? <p>Bu listede burada iş yok.</p> : (
                <ul>{yerIsleri.map((r) => <li key={r.anahtar}><span>{parcaAdi(r)}<small>{isTuru(r)}</small></span><Rozet ton={durumRozeti(r).ton}>{durumRozeti(r).ad}</Rozet></li>)}</ul>
              )}
              {yetki.planYaz && verilecek.length > 0 && <Dugme tur="birincil" simge="truck" onClick={() => { ver(verilecek); }}>{verilecek.length === 1 ? 'Araca ver' : `${String(verilecek.length)} işi araca ver`}</Dugme>}
            </div>
          )}
        </div>
      )}
      <div className="tc-si-araclar">
        <header className="tc-si-araclar-bas">
          <span className="tc-si-iki"><b>{gun}</b><small>{bekleyen.length} iş araç bekliyor</small></span>
          {hepsiOnayliMi(veri) && <Rozet ton="tamam">Onaylı</Rozet>}
          {/* Simgesiz: iki düğme başlığın yanına sığar, ikinci satıra düşüp iş tablosunu aşağı itmez. */}
          <span className="tc-si-eylem">
            {yetki.planYaz && !gunKilitli && bekleyen.length > 0 && veri.araclar.length > 0 && <Dugme tur="birincil" disabled={dagitmaYok !== null || !duzenlenebilir} yukleniyor={dagitim.calisiyor} title={dagitmaYok ?? 'Her işi yolu en az uzatan araca koyar; araçlardaki işlere dokunmaz'} onClick={() => { void dagit(); }}>Araçlara dağıt</Dugme>}
            {yetki.onayla && onaysizlar.length > 0 && <Dugme tur={yetki.planYaz && bekleyen.length > 0 ? 'ikincil' : 'birincil'} disabled={komut.isPending || paletYaziliyor || veri.onayEngelleri.length > 0} title={veri.onayEngelleri.join('\n') || 'Onaysız araçların hepsini birden onaylar; tek araç kendi kartından onaylanır'} onClick={() => { onaySoruYaz(true); }}>{onaysizlar.length < doluSayisi ? 'Kalanı onayla' : 'Hepsini onayla'}</Dugme>}
            {yetki.onayla && gunKilitli && <Dugme simge="lock" disabled={komut.isPending || veri.sonuclar.length > 0 || yoldakiVar(veri)} title={veri.sonuclar.length > 0 ? 'Teslim sonucu girilmiş; önce sonuçlar geri alınır' : yoldakiVar(veri) ? YOLDAKI_VAR : 'Araçları yeniden düzenlenir yapar'} onClick={() => { onayDegistir('onayi-kaldir'); }}>Onayı kaldır</Dugme>}
          </span>
        </header>
        {onaysizlar.length > 0 && veri.onayEngelleri.length > 0 && <ul className="tc-si-engel" aria-label="Onay engelleri">{veri.onayEngelleri.map((e) => <li key={e}>{e}</li>)}</ul>}
        {dagitmaYok !== null && veri.araclar.length > 0 && <p className="tc-si-soluk">{dagitmaYok}: saat, km ve dağıtma kapalı; araca elle verilir.</p>}
        {veri.araclar.length === 0 && <p className="tc-si-soluk">Tanımlı araç yok; Araçlar sayfasında eklenir.</p>}
        {gosterilen.map((a) => {
          const renk = renkler.get(a.id)!, rota = veri.rotalar.find((r) => r.aracId === a.id), o = aracOzeti(veri, a.id), h = rota?.hesap ?? null;
          const acik = secim.aracId === a.id, sec = () => { secimYaz({ aracId: acik ? null : a.id, noktaId: null, ad: a.ad }); };
          if (acik) {
            return (
              <div key={a.id} data-acik="">
                <AracRotasi arac={a} renk={renk} rota={rota} secili vurgulu={null} isler={isler} noktalar={noktalar} kalemler={kalemler} araclar={veri.araclar} kapali={kapali} duzenlenebilir={duzenlenebilir && !aracOnayliMi(veri, a.id)}
                  isYazabilir={false} bosMetin="Aşağıdaki işlerde “Araca ver”e basın." tarih={tarih} amac={veri.amac} sonuclar={null} sonucYazabilir={false} sefer={<SeferSatiri veri={veri} arac={a} kapali={komut.isPending || dagitim.calisiyor || paletYaziliyor} />}
                  islem={{
                    sec, kilit: () => { kaydet(kilitDegistir(rotalar, a.id)); },
                    isiTasi: (isId, hedef, sira) => { kaydet(hedef === null ? bekleyeneAl(rotalar, isId) : isiTasi(rotalar, isId, isler.get(isId)?.tur ?? 'teslimat', hedef, sira)); },
                    siraDegistir: (eski, yeni) => { kaydet(ogeyiTasi(rotalar, a.id, eski, yeni)); },
                    araDonusEkle: (sira) => { kaydet(araDonusEkle(rotalar, a.id, sira)); }, araDonusSil: (sira) => { kaydet(ogeyiSil(rotalar, a.id, sira)); },
                    sabitle: bos, duzenle: bos, iptalEt: bos, durumDegistir: bos,
                  }} />
              </div>
            );
          }
          // Kapalı kart iki satırdır ki dört araçla iş tablosu ilk ekranda kalsın; şoför seçilince plaka yalnız açık kartta yazar.
          return (
            <button key={a.id} type="button" className="tc-si-arac" data-renk={renk} aria-expanded={false} title={[a.plaka, o.bilinmeyen > 0 ? yukuBilinmeyenMetni(o.bilinmeyen) : null].filter(Boolean).join(' · ') || undefined} onClick={sec}>
              <span className="tc-si-arac-ad"><i className="tc-si-renk" aria-hidden="true" /><b>{a.ad}</b>{(rota?.sofor?.ad ?? a.plaka) !== null && <small>{rota?.sofor?.ad ?? a.plaka}</small>}</span>
              {rota?.dondu ? <Rozet ton="pasif" gorunum="cizgi">Döndü</Rozet> : rota?.yolaCikis != null ? <Rozet ton="tamam" gorunum="cizgi">Yolda</Rozet> : aracOnayliMi(veri, a.id) ? <Rozet ton="tamam" gorunum="cizgi">Onaylı</Rozet> : o.uyari > 0 ? <Rozet ton={o.engel ? 'hata' : 'uyari'} gorunum="cizgi">{o.uyari} {o.engel ? 'engel' : 'uyarı'}</Rozet> : <Rozet ton="bilgi" gorunum="cizgi">Taslak</Rozet>}
              <Simge ad="next" boyut="k" />
              <small className="tc-si-arac-ozet">
                {kapali.has(a.id) && <><b className="tc-si-soforsuz">{ilkHarfiBuyuk(kapali.get(a.id)!)}</b> · </>}{rota?.sofor == null && <><b className="tc-si-soforsuz">Şoför yok</b> · </>}{seferMetni(rota?.seferNo) !== null && `${seferMetni(rota?.seferNo)!} · `}{o.durak} durak{h === null ? '' : ` · ${rotaKilometresi(h)} · dönüş ${saatMetni(h.donus)}`}<span className="tc-si-arac-yuk"> · <span {...(o.asiyor ? { 'data-gec': true } : {})}>{aracYukKisa(o, a.kapasiteKilogram)}</span></span>
              </small>
            </button>
          );
        })}
        {bosAraclar.length > 0 && (
          <div className="tc-si-bos">
            <span>Boş:</span>
            {bosAraclar.map((a) => (
              <span key={a.id} data-renk={renkler.get(a.id)}>
                <Dugme title={a.plaka ?? undefined} aria-expanded={false} onClick={() => { secimYaz({ aracId: a.id, noktaId: null, ad: a.ad }); }}><i className="tc-si-renk" aria-hidden="true" />{[a.ad, seferMetni(veri.rotalar.find((r) => r.aracId === a.id)?.seferNo), kapali.get(a.id)].filter(Boolean).join(' · ')}</Dugme>
              </span>
            ))}
          </div>
        )}
      </div>
      <OnayPenceresi acik={onaySoru} baslik={onaysizlar.length === 1 ? `${veri.araclar.find((a) => a.id === onaysizlar[0]!.aracId)?.ad ?? 'Araç'} onaylansın mı?` : `${String(onaysizlar.length)} araç onaylansın mı?`} onayMetni="Onayla" yukleniyor={komut.isPending} vazgec={() => { onaySoruYaz(false); }} onayla={() => { onayDegistir('onayla'); }}>
        <p>{onaysizlar.length === 1 ? 'Araç kilitlenir, gidecekleri' : 'Araçlar kilitlenir, gidecekler'} depo işlerine düşer.</p>
        {bekleyen.length > 0 && <p><b>{bekleyen.length} iş</b> araç bekliyor; onaylı araca iş eklenmez.</p>}
        {bilinmeyen > 0 && <p>{yukuBilinmeyenMetni(bilinmeyen)}.</p>}
      </OnayPenceresi>
      {dagitim.pencere}
    </section>
  );
}
