import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { PfmeaCevabi, PfmeaSatiri, ProsesParcaCevabi } from '#paylasilan/sozlesme/proses.ts';
import { DurumKutusu, Dugme, Menu, OnayPenceresi, Rozet, Simge, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { ApTablosuFormu, PfmeaFormu, PfmeaPaneli, pfmeaYaz } from './PfmeaFormu.tsx';
import { AKSIYON_DURUMU, AKSIYON_TURU, AP, UYARI_METNI, aralikMetni, listeKur, pfmeaSuz, pfmeaUyarilari, puanMetni, sayac, type PfmeaSuzgeci } from './pfmea.ts';

const tarih = (z: string): string => new Date(z).toLocaleDateString('tr-TR');

type Kolon = Sutun<PfmeaSatiri>;
const metin = (x: string | null) => x ?? '—';
const puanHucresi = (x: number | null) => puanMetni(x);
const apRozeti = (o: PfmeaSatiri['oncelik']) => (o === null ? '—' : <Rozet ton={AP[o].ton}>{AP[o].metin}</Rozet>);

// Dar ekranda panel yer bulmaz: zincir yan pencerede açılır (3966 a). Geniş ekranda panel matrisin yanındadır. jsdom gibi matchMedia'sız
// ortamda sorgu tutmaz.
function useMedya(sorgu: string): boolean {
  const [tutar, tutarYaz] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(sorgu).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const m = window.matchMedia(sorgu);
    const dinle = () => { tutarYaz(m.matches); };
    m.addEventListener('change', dinle);
    return () => { m.removeEventListener('change', dinle); };
  }, [sorgu]);
  return tutar;
}

// Matris sütunları AIAG-VDA PFMEA formunun sırasıdır; operasyon grup başlığındadır. Uyarı hata türü hücresinde simgeyle, tam metni panelde.
// Panel yanda açıkken (1280 ve üstü) matris dar kalır: yalnız hata türü ve puanlar görünür; gizlenen alanlar paneldedir.
const YAN_PANELDE_GIZLI = new Set(['islev', 'etki', 'neden', 'onleme', 'tespit', 'aksiyon', 'sonra']);

function sutunlar(veri: PfmeaCevabi, parca: ProsesParcaCevabi, secili: number | null, yanPanel: boolean, yazabilir: boolean, sil: (s: PfmeaSatiri) => void): Kolon[] {
  const k: Kolon[] = [
    {
      anahtar: 'islev', baslik: 'İşlev / karakteristik', hucre: (s) => {
        const b = s.balonNo === null ? null : veri.balonlar.find((x) => x.no === s.balonNo) ?? null;
        return (
          <span className="tc-proses-pf-islev">
            {metin(s.islev)}
            {s.balonNo !== null && <small>Karakteristik {s.balonNo}{b === null ? '' : ` · ${b.nominal}`}</small>}
            {b?.sinif != null && <Rozet ton={b.sinif === 'CC' ? 'hata' : 'uyari'} gorunum="cizgi">{b.sinif}</Rozet>}
          </span>
        );
      },
    },
    {
      anahtar: 'hata', baslik: 'Hata türü', hucre: (s) => {
        const u = pfmeaUyarilari(s, veri.balonlar, parca.operasyonlar);
        return (
          <span className="tc-proses-pf-hucre-hata" data-secili={s.sira === secili ? '' : undefined}>
            {s.sira === secili && <Simge ad="chev-right" />}<b>{s.hataTuru}</b>
            {u.length > 0 && <span className="tc-proses-pf-uyari-simge" title={u.map((x) => UYARI_METNI[x]).join(' ')}><Simge ad="alert" /><span className="tc-gizli-etiket">{`${String(u.length)} uyarı`}</span></span>}
          </span>
        );
      },
    },
    { anahtar: 'etki', baslik: 'Etki', hucre: (s) => metin(s.etki) },
    { anahtar: 's', baslik: 'S', hizala: 'sag', kirilmaz: true, hucre: (s) => puanHucresi(s.siddet) },
    { anahtar: 'neden', baslik: 'Neden', hucre: (s) => metin(s.neden) },
    { anahtar: 'onleme', baslik: 'Önleme', hucre: (s) => metin(s.onleme) },
    { anahtar: 'o', baslik: 'O', hizala: 'sag', kirilmaz: true, hucre: (s) => puanHucresi(s.olasilik) },
    { anahtar: 'tespit', baslik: 'Tespit', hucre: (s) => metin(s.tespit) },
    { anahtar: 'd', baslik: 'D', hizala: 'sag', kirilmaz: true, hucre: (s) => puanHucresi(s.tespitPuani) },
    { anahtar: 'ap', baslik: 'AP', kirilmaz: true, hucre: (s) => apRozeti(s.oncelik) },
    {
      anahtar: 'aksiyon', baslik: 'Aksiyon', hucre: (s) => (s.aksiyonlar.length === 0 ? (s.gerekce === null ? '—' : `Aksiyonsuz: ${s.gerekce}`)
        : s.aksiyonlar.map((a) => `${AKSIYON_DURUMU[a.durum].metin}: ${a.metin}`).join(' · ')),
    },
    { anahtar: 'sonra', baslik: 'Sonra', kirilmaz: true, hucre: (s) => apRozeti(s.sonraOncelik) },
  ];
  const gorunen = !yanPanel ? k : k.filter((x) => !YAN_PANELDE_GIZLI.has(x.anahtar));
  if (yazabilir) {
    gorunen.push({
      anahtar: 'islem', baslik: '', kirilmaz: true, csv: false, hucre: (s) => (
        <Menu etiket={`${s.hataTuru} için diğer işlemler`} simge="more" ogeler={[{ anahtar: 'sil', baslik: 'Zinciri sil', simge: 'trash', sec: () => { sil(s); } }]} />
      ),
    });
  }
  return gorunen;
}

const aksiyonMetni = (s: PfmeaSatiri): string | null => (s.aksiyonlar.length === 0 ? null : s.aksiyonlar.map((a) =>
  `${AKSIYON_TURU[a.tur]}: ${a.metin} (${[a.sorumlu, a.sonGun, AKSIYON_DURUMU[a.durum].metin, a.tamamlanma, a.kanit].filter(Boolean).join(', ')})`).join('; '));

function csv(veri: PfmeaCevabi, parca: ProsesParcaCevabi, satirlar: readonly PfmeaSatiri[]) {
  const basliklar = ['Sıra', 'Op', 'İşlem', 'İşlev', 'Hata türü', 'Etki', 'Şiddet', 'Neden', 'Olasılık', 'Önleme', 'Tespit', 'Tespit puanı', 'Öncelik',
    'Karakteristik', 'Sınıf', 'Aksiyonlar', 'Sonra şiddet', 'Sonra olasılık', 'Sonra tespit', 'Sonra öncelik', 'Aksiyonsuz gerekçe'];
  csvIndir(`pfmea-${parca.malzeme.kod}`, basliklar, satirlar.map((s) => {
    const b = veri.balonlar.find((x) => x.no === s.balonNo);
    return [s.sira, s.opNo, parca.operasyonlar.find((o) => o.opNo === s.opNo)?.ad ?? null, s.islev, s.hataTuru, s.etki, s.siddet, s.neden, s.olasilik,
      s.onleme, s.tespit, s.tespitPuani, s.oncelik === null ? null : AP[s.oncelik].metin, s.balonNo, b?.sinif ?? null, aksiyonMetni(s),
      s.sonraSiddet, s.sonraOlasilik, s.sonraTespit, s.sonraOncelik === null ? null : AP[s.sonraOncelik].metin, s.gerekce];
  }));
}

type Pencere = { tur: 'satir'; satir: PfmeaSatiri | null } | { tur: 'ap' } | { tur: 'sil'; satir: PfmeaSatiri } | null;

// PFMEA Risk adımı (3848-2, 3966 a): parça başına tek kayıt, zorunlu değil (3277-3 a). Bütün zincirler tek matriste, operasyon
// grubunda; yazan rolde satır seçilince form geniş ekranda matrisin yanında (1280 altında altında), telefonda yan pencerede açılır. Yazma proses.pfmea-yaz, öncelik tablosu proses.pfmea-ap-ayar (yalnız yönetici).
export function PfmeaSekmesi({ parca }: { parca: ProsesParcaCevabi }) {
  const no = parca.malzeme.no;
  const yetki = useYetki();
  const yazabilir = yetki.var('proses.pfmea-yaz');
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [suzgec, suzgecYaz] = useState<PfmeaSuzgeci>('oncelik');
  const [pencere, pencereYaz] = useState<Pencere>(null);
  const [mesgul, mesgulYaz] = useState(false);
  const [secili, seciliYaz] = useState<number | null>(null);
  const dar = useMedya('(max-width: 767px)');
  const genis = useMedya('(min-width: 1280px)');
  const matrisKok = useRef<HTMLDivElement>(null);
  // 1280 altında panel matrisin altındadır: seçilen zincirin formu görünür alana gelir.
  useEffect(() => {
    if (secili === null || genis) return;
    const panel = matrisKok.current?.querySelector('.tc-proses-pf-panel');
    if (panel instanceof HTMLElement && typeof panel.scrollIntoView === 'function') panel.scrollIntoView({ block: 'start' });
  }, [secili, genis]);
  const sorgu = useQuery({
    queryKey: anahtarlar.pfmea(no),
    queryFn: () => api.get<PfmeaCevabi>(`/proses/pfmea?malzemeNo=${String(no)}`),
  });

  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />;
  const veri = sorgu.data;
  const pfmea = veri.pfmea;

  const yaz = async (govde: Parameters<typeof pfmeaYaz>[1], basari: string) => {
    mesgulYaz(true);
    try {
      await pfmeaYaz(no, govde);
      await istemci.invalidateQueries({ queryKey: anahtarlar.pfmea(no) });
      bildirim.bildir('tamam', basari);
      // Kayıt sürerken açılan başka pencere kapanmasın: yalnız silme onayı kapanır.
      pencereYaz((p) => (p?.tur === 'sil' ? null : p));
    } catch (e) {
      bildirim.bildir('hata', e instanceof Error ? e.message : 'PFMEA kaydedilemedi.');
    } finally {
      mesgulYaz(false);
    }
  };
  const apDugmesi = yetki.var('proses.pfmea-ap-ayar') && (
    <Dugme simge="gear" aria-label="Öncelik tablosu" onClick={() => { pencereYaz({ tur: 'ap' }); }}><span className="tc-proses-pf-dar-gizle">Öncelik tablosu</span></Dugme>
  );
  const pencereler = (
    <>
      {pencere?.tur === 'satir' && <PfmeaFormu malzemeNo={no} veri={veri} operasyonlar={parca.operasyonlar} satir={pencere.satir} kapat={() => { pencereYaz(null); }} />}
      {pencere?.tur === 'ap' && <ApTablosuFormu kurallar={veri.apKurallari} kapat={() => { pencereYaz(null); }} />}
      {pencere?.tur === 'sil' && pfmea !== null && (
        <OnayPenceresi acik baslik="Hata zinciri silinsin mi?" onayMetni="Sil" tehlikeli yukleniyor={mesgul} vazgec={() => { pencereYaz(null); }}
          onayla={() => { void yaz({ surum: pfmea.surum, satirlar: listeKur(pfmea.satirlar, pencere.satir.sira, null) }, 'Hata zinciri silindi.'); }}>
          <p>"{pencere.satir.hataTuru}" zinciri PFMEA'dan çıkar; kayıt yeni sürüm açar.</p>
        </OnayPenceresi>
      )}
    </>
  );

  if (pfmea === null) {
    return (
      <div className="tc-proses-pf">
        <DurumKutusu durum="bos" mesaj="Bu parçada PFMEA başlatılmadı. PFMEA zorunlu değildir; müşteri ya da APQP projesi isterse başlatılır." />
        <div className="tc-proses-pf-arac">
          {yazabilir && (
            <Dugme tur="birincil" simge="plus" yukleniyor={mesgul} onClick={() => { void yaz({ surum: null, satirlar: [] }, 'PFMEA başlatıldı.'); }}>PFMEA başlat</Dugme>
          )}
          {apDugmesi}
        </div>
        {pencereler}
      </div>
    );
  }

  const say = sayac(pfmea.satirlar);
  const gorunen = pfmeaSuz(pfmea.satirlar, suzgec);
  // Grup operasyon sırasıyla; grup içinde süzgecin sırası korunur. Operasyonsuz zincir sonda.
  const opSirasi = (x: number | null) => (x === null ? Number.MAX_SAFE_INTEGER : x);
  const matris = [...gorunen].sort((a, b) => opSirasi(a.opNo) - opSirasi(b.opNo));
  const opAnahtari = (x: number | null) => (x === null ? 'yok' : String(x));
  const opMetni = (x: number | null) => {
    if (x === null) return 'Operasyon seçilmedi';
    const op = parca.operasyonlar.find((o) => o.opNo === x);
    return `OP ${String(x)}${op === undefined ? ' · rotada yok' : ` · ${op.ad}`}`;
  };
  const grupBasligi = (anahtar: string) => {
    const zs = pfmea.satirlar.filter((x) => opAnahtari(x.opNo) === anahtar);
    const yuksek = zs.filter((x) => x.oncelik === 'yuksek').length;
    const acik = zs.filter((x) => x.aksiyonlar.some((a) => a.durum === 'acik')).length;
    const enS = Math.max(0, ...zs.map((x) => x.siddet ?? 0));
    return [opMetni(anahtar === 'yok' ? null : Number(anahtar)), `${String(zs.length)} zincir`, yuksek > 0 ? `${String(yuksek)} Yüksek` : null,
      enS > 0 ? `en yüksek S ${String(enS)}` : null, acik > 0 ? `${String(acik)} açık aksiyon` : null].filter(Boolean).join(' · ');
  };
  const seciliSatir = secili === null ? null : matris.find((x) => x.sira === secili) ?? null;
  const sec = (x: PfmeaSatiri) => { if (dar) pencereYaz({ tur: 'satir', satir: x }); else seciliYaz(x.sira); };
  const komsu = (yon: 1 | -1) => {
    const i = seciliSatir === null ? -1 : matris.indexOf(seciliSatir);
    const h = matris[i + yon];
    return i < 0 || h === undefined ? null : () => { seciliYaz(h.sira); };
  };
  const secenekler: { s: PfmeaSuzgeci; metin: string }[] = [
    { s: 'oncelik', metin: 'Yüksek önce' }, { s: 'yuksek', metin: `Yalnız Yüksek (${String(say.yuksek)})` },
    { s: 'acik', metin: `Aksiyon açık (${String(say.acik)})` }, { s: 'hepsi', metin: `Hepsi (${String(say.hepsi)})` },
  ];
  // Dar ekranda tek satıra kısalır; tamamı başlıkta.
  const surumMetni = `PFMEA sürüm ${String(pfmea.surum)} · ${tarih(pfmea.guncelleme)}${pfmea.guncelleyen === null ? '' : ` · ${pfmea.guncelleyen}`}`;
  return (
    <div className="tc-proses-pf">
      <div className="tc-proses-pf-arac">
        <span className="tc-proses-not" title={surumMetni}>{surumMetni}</span>
        <span className="tc-proses-pf-sag">
          {apDugmesi}
          <Dugme simge="download" aria-label="CSV indir" disabled={pfmea.satirlar.length === 0} onClick={() => { csv(veri, parca, gorunen); }}>
            <span className="tc-proses-pf-dar-gizle">CSV</span>
          </Dugme>
          {yazabilir && <Dugme tur="birincil" simge="plus" onClick={() => { pencereYaz({ tur: 'satir', satir: null }); }}>Hata zinciri ekle</Dugme>}
        </span>
      </div>
      {veri.apKurallari.length === 0 && (
        <p className="tc-proses-uyari" data-ton="bilgi">
          <Simge ad="help" />Eylem önceliği tablosu boş: öncelik hesaplanmaz. Tabloyu yönetici "Öncelik tablosu" düğmesiyle girer.
        </p>
      )}
      {veri.apKurallari.length > 0 && (
        <details className="tc-proses-pf-kurallar">
          <summary>Öncelik tablosu ({veri.apKurallari.length} kural{veri.apVarsayilan ? ', el kitabı varsayılanı' : ''})</summary>
          <ol>
            {veri.apKurallari.map((k, i) => (
              <li key={i}>Şiddet {aralikMetni(k.siddet)} · Olasılık {aralikMetni(k.olasilik)} · Tespit {aralikMetni(k.tespit)} → {AP[k.oncelik].metin}</li>
            ))}
          </ol>
        </details>
      )}
      {pfmea.satirlar.length > 0 && (
        <div className="tc-proses-rev tc-proses-pf-suzgecler" role="group" aria-label="Göster">
          {secenekler.map((x) => (
            <button key={x.s} type="button" className="tc-proses-rev-dugme tc-proses-pf-suzgec" aria-pressed={suzgec === x.s} onClick={() => { suzgecYaz(x.s); }}>{x.metin}</button>
          ))}
        </div>
      )}
      {pfmea.satirlar.length === 0 ? <DurumKutusu durum="bos" mesaj="PFMEA'da henüz hata zinciri yok." />
        : gorunen.length === 0 ? <p className="tc-proses-not">{suzgec === 'yuksek' ? 'Öncelik Yüksek zincir yok.' : 'Açık aksiyon yok.'}</p>
        : (
          <div ref={matrisKok} className="tc-proses-pf-matris" data-panel={seciliSatir !== null && !dar ? '' : undefined}>
            <Tablo etiket="PFMEA matrisi" kip="kaydir" sutunlar={sutunlar(veri, parca, seciliSatir?.sira ?? null, seciliSatir !== null && genis, yazabilir, (x) => { pencereYaz({ tur: 'sil', satir: x }); })}
              satirlar={matris} satirAnahtari={(x) => x.sira} {...(yazabilir ? { satirSec: sec } : {})}
              grup={{ yol: (x) => [opAnahtari(x.opNo)], baslik: (y) => grupBasligi(y[0] ?? '') }} />
            {seciliSatir !== null && !dar && (
              <PfmeaPaneli key={`${String(seciliSatir.sira)}-${String(pfmea.surum)}`} malzemeNo={no} veri={veri} operasyonlar={parca.operasyonlar} satir={seciliSatir}
                baslik={`${opMetni(seciliSatir.opNo)} · zincir ${String(matris.indexOf(seciliSatir) + 1)}/${String(matris.length)}`}
                onceki={komsu(-1)} sonraki={komsu(1)} kapat={() => { seciliYaz(null); }} uyarilar={pfmeaUyarilari(seciliSatir, veri.balonlar, parca.operasyonlar).map((u) => ({
                  metin: UYARI_METNI[u], yol: u === 'sinifsiz-yuksek' ? `/kalite-merkezi/resimler?parca=${String(no)}` : null,
                }))} />
            )}
          </div>
        )}
      {pencereler}
    </div>
  );
}
