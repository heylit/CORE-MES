import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { PfmeaCevabi, PfmeaSatiri, ProsesParcaCevabi } from '#paylasilan/sozlesme/proses.ts';
import { DurumKutusu, Dugme, Menu, OnayPenceresi, Rozet, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { ApTablosuFormu, PfmeaFormu, pfmeaYaz } from './PfmeaFormu.tsx';
import { AKSIYON_DURUMU, AKSIYON_TURU, AP, UYARI_METNI, aksiyonVar, aralikMetni, listeKur, pfmeaSuz, pfmeaUyarilari, puanMetni, sayac, type PfmeaSuzgeci } from './pfmea.ts';

const tarih = (z: string): string => new Date(z).toLocaleDateString('tr-TR');
const gun = (t: string): string => new Date(`${t}T00:00:00`).toLocaleDateString('tr-TR');

function ZincirKarti({ s, veri, parca, yazabilir, duzenle, sil }: {
  s: PfmeaSatiri; veri: PfmeaCevabi; parca: ProsesParcaCevabi; yazabilir: boolean; duzenle: () => void; sil: () => void;
}) {
  const op = s.opNo === null ? null : parca.operasyonlar.find((o) => o.opNo === s.opNo) ?? null;
  const b = s.balonNo === null ? null : veri.balonlar.find((x) => x.no === s.balonNo) ?? null;
  const uyarilar = pfmeaUyarilari(s, veri.balonlar, parca.operasyonlar);
  const opMetni = s.opNo === null ? 'Operasyon seçilmedi' : `OP ${String(s.opNo)}${op === null ? '' : ` · ${op.ad}`}`;
  // Boş alan gösterilmez: kart dolu alan kadar uzar.
  const zincir = ([['Etki', s.etki], ['Neden', s.neden], ['Önleme', s.onleme], ['Tespit', s.tespit]] as [string, string | null][])
    .flatMap(([ad, deger]) => (deger === null ? [] : [[ad, deger] as const]));
  return (
    <article className="tc-proses-pf-kart" aria-label={`${s.hataTuru} hata zinciri`}>
      <header className="tc-proses-pf-kb">
        <span className="tc-proses-pf-etiket">
          {s.oncelik === null ? <Rozet ton="pasif" gorunum="cizgi">Öncelik yok</Rozet> : <Rozet ton={AP[s.oncelik].ton}>{AP[s.oncelik].metin}</Rozet>}
        </span>
        {yazabilir && (
          <span className="tc-proses-nc-eylem">
            <Dugme simge="edit" aria-label={`${s.hataTuru} düzenle`} onClick={duzenle} />
            <Menu etiket={`${s.hataTuru} için diğer işlemler`} simge="more" ogeler={[{ anahtar: 'sil', baslik: 'Zinciri sil', simge: 'trash', sec: sil }]} />
          </span>
        )}
      </header>
      <p className="tc-proses-pf-op">{opMetni}</p>
      <h4 className="tc-proses-pf-hata">{s.hataTuru}</h4>
      {(s.islev !== null || b !== null || s.balonNo !== null) && (
        <p className="tc-proses-pf-satir">
          {b !== null && b.sinif !== null && <Rozet ton={b.sinif === 'CC' ? 'hata' : 'uyari'} gorunum="cizgi">{b.sinif}</Rozet>}
          {s.balonNo !== null && <span>Karakteristik {s.balonNo}{b === null ? '' : ` · ${b.nominal}`}</span>}
          {s.islev !== null && <span>İşlev: {s.islev}</span>}
        </p>
      )}
      {zincir.length > 0 && (
        <dl className="tc-proses-pf-zincir">
          {zincir.map(([ad, deger]) => <div key={ad}><dt>{ad}</dt><dd>{deger}</dd></div>)}
        </dl>
      )}
      <p className="tc-proses-pf-puanlar">
        <span>Şiddet <b>{puanMetni(s.siddet)}</b></span>
        <span>Olasılık <b>{puanMetni(s.olasilik)}</b></span>
        <span>Tespit <b>{puanMetni(s.tespitPuani)}</b></span>
      </p>
      {uyarilar.map((u) => (
        <div key={u} className="tc-proses-uyari tc-proses-pf-uyari" data-ton="uyari">
          <p><Simge ad="alert" />{UYARI_METNI[u]}</p>
          {u === 'sinifsiz-yuksek' && (
            <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={`/kalite-merkezi/resimler?parca=${String(parca.malzeme.no)}`}>
              <Simge ad="chev-right" />Kalite Merkezi'nde aç
            </Link>
          )}
        </div>
      ))}
      {(aksiyonVar(s) || uyarilar.length === 0) && (
        <footer className="tc-proses-pf-aksiyon">
          {s.aksiyonlar.length === 0 ? <span className="tc-proses-not">{s.gerekce === null ? 'Aksiyon yok' : `Aksiyonsuz: ${s.gerekce}`}</span> : (
            <ul className="tc-proses-pf-aksiyonlar" aria-label="Aksiyonlar">
              {s.aksiyonlar.map((a, i) => (
                <li key={i} data-durum={a.durum}>
                  <Rozet ton={AKSIYON_DURUMU[a.durum].ton} gorunum="cizgi">{AKSIYON_DURUMU[a.durum].metin}</Rozet>
                  <span>{AKSIYON_TURU[a.tur]}: {a.metin}</span>
                  <small>{[a.sorumlu, a.sonGun === null ? null : `son gün ${gun(a.sonGun)}`, a.tamamlanma === null ? null : `tamamlandı ${gun(a.tamamlanma)}`, a.kanit]
                    .filter(Boolean).join(' · ') || 'Sorumlu ve son gün yok'}</small>
                </li>
              ))}
            </ul>
          )}
          {s.sonraSiddet !== null && (
            <p className="tc-proses-pf-sonra">
              <span>Aksiyon sonrası S {puanMetni(s.sonraSiddet)} · O {puanMetni(s.sonraOlasilik)} · D {puanMetni(s.sonraTespit)}</span>
              {s.sonraOncelik !== null && <Rozet ton={AP[s.sonraOncelik].ton}>{`Sonra ${AP[s.sonraOncelik].metin}`}</Rozet>}
            </p>
          )}
        </footer>
      )}
    </article>
  );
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

// PFMEA sekmesi (3848-2): parça başına tek kayıt, zorunlu değil (3277-3 a). Zincir başına kompakt kart, öncelik süzgeci,
// uyarılar kart içinde (önizleme #a-pfmea). Yazma proses.pfmea-yaz, öncelik tablosu proses.pfmea-ap-ayar (yalnız yönetici).
export function PfmeaSekmesi({ parca }: { parca: ProsesParcaCevabi }) {
  const no = parca.malzeme.no;
  const yetki = useYetki();
  const yazabilir = yetki.var('proses.pfmea-yaz');
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [suzgec, suzgecYaz] = useState<PfmeaSuzgeci>('oncelik');
  const [pencere, pencereYaz] = useState<Pencere>(null);
  const [mesgul, mesgulYaz] = useState(false);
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
          <div className="tc-proses-pf-kartlar">
            {gorunen.map((s) => (
              <ZincirKarti key={s.sira} s={s} veri={veri} parca={parca} yazabilir={yazabilir}
                duzenle={() => { pencereYaz({ tur: 'satir', satir: s }); }} sil={() => { pencereYaz({ tur: 'sil', satir: s }); }} />
            ))}
          </div>
        )}
      {pencereler}
    </div>
  );
}
