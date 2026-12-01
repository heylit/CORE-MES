import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { IsMerkezleriCevabi, IstasyonlarCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { RaciCevabi, RaciHarfi, RaciSureci } from '#paylasilan/sozlesme/kisiler.ts';
import { Dugme, DurumKutusu, Secim, Simge } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import './sorumluluk.css';

// İstasyonlar > Sorumluluk (3974 a): kisiler modülünün sorumluluk matrisini (RACI) seçili iş merkezi ya da istasyon için
// salt okunur gösterir. Matris kisiler'indir; bu modül onun ekranını ithal edemez (aynı kat, ADR 0006), yalnız ucunu okur.
// Düzenleme Personel > Sorumluluk'tadır; düzenleyebilene bağlantı gösterilir.
const HARF_ADI: Record<RaciHarfi, string> = { R: 'Yapan', A: 'Onaylayan', C: 'Danışılan', I: 'Bilgilendirilen' };
const SUREC_ADI: Record<RaciSureci, string> = {
  uretim: 'Üretim', plan: 'Plan', kalite: 'Kalite', tedarik: 'Tedarik', finans: 'Finans', bakim: 'Bakım ve mühendislik', diger: 'Diğer',
};
const SURECLER = Object.keys(SUREC_ADI) as RaciSureci[];
const KISI_GOSTER = 3;

// Seçim değeri: '' tesis, 'm<id>' iş merkezi, 'i<id>' istasyon.
function sorguMetni(kapsam: string): string {
  const no = Number(kapsam.slice(1));
  if (kapsam.startsWith('m') && no > 0) return `?isMerkeziId=${no}`;
  if (kapsam.startsWith('i') && no > 0) return `?istasyonId=${no}`;
  return '';
}

function Harf({ harf, ozel, etiket }: { harf: RaciHarfi | null; ozel: boolean; etiket: string }) {
  const ad = `${etiket}: ${harf ? HARF_ADI[harf] : 'boş'}${ozel ? ', bu kapsama özel' : ''}`;
  return (
    <span className={`tc-ist-raci-harf${harf ? ` tc-ist-raci-${harf}` : ' tc-ist-raci-bos'}${ozel ? ' tc-ist-raci-ozel' : ''}`} role="img" aria-label={ad} title={ad}>
      {harf ?? '·'}
    </span>
  );
}

export function Sorumluluk() {
  const islemler = useOturum().data?.islemler ?? [];
  const duzenleyebilir = islemler.includes('kisiler.raci-yaz');
  const [kapsam, kapsamYaz] = useState('');
  const [surec, surecYaz] = useState<RaciSureci | ''>('');
  const kapsamli = kapsam !== '';

  const veri = useQuery({ queryKey: anahtarlar.sorumluluk(kapsam), queryFn: () => api.get<RaciCevabi>(`/raci${sorguMetni(kapsam)}`) });
  const kapsamlar = useQuery({
    queryKey: anahtarlar.sorumluluk('kapsamlar'),
    queryFn: async () => {
      const [m, i] = await Promise.all([api.get<IsMerkezleriCevabi>('/is-merkezleri'), api.get<IstasyonlarCevabi>('/istasyonlar')]);
      return { merkezler: m.isMerkezleri.filter((x) => x.aktif), istasyonlar: i.istasyonlar.filter((x) => x.aktif) };
    },
  });
  const m = veri.data;
  const hucre = useMemo(() => new Map((m?.hucreler ?? []).map((h) => [`${h.faaliyetId}:${h.rolId}`, h])), [m]);

  const kapsamSecenekleri = [
    { deger: '', baslik: 'Tesis geneli' },
    ...(kapsamlar.data?.merkezler ?? []).map((x) => ({ deger: `m${x.id}`, baslik: `İş merkezi: ${x.kod} ${x.ad}` })),
    ...(kapsamlar.data?.istasyonlar ?? []).map((x) => ({ deger: `i${x.id}`, baslik: `İstasyon: ${x.kod} ${x.ad}` })),
  ];

  const icerik = () => {
    if (veri.isPending) return <DurumKutusu durum="yukleniyor" />;
    if (veri.isError || !m) return <DurumKutusu durum="hata" yenile={() => void veri.refetch()} />;
    const faaliyetler = m.faaliyetler.filter((f) => f.aktif && (surec === '' || f.surec === surec));
    const dolu = new Set(m.hucreler.filter((h) => h.harf !== null).map((h) => h.rolId));
    const roller = m.roller.filter((r) => dolu.has(r.id));
    if (faaliyetler.length === 0 || roller.length === 0) {
      return <DurumKutusu durum="bos" mesaj="Bu kapsamda henüz sorumluluk yazılmamış. Matris Personel > Sorumluluk'ta yazılır." />;
    }
    return (
      <div className="tc-ist-raci-kap">
        <table className="tc-ist-raci-tablo" aria-label="Sorumluluk matrisi">
          <thead>
            <tr>
              <th scope="col" className="tc-ist-raci-ilk">Faaliyet</th>
              {roller.map((r) => <th key={r.id} scope="col">{r.ad}<small>{r.kisiler.length} kişi</small></th>)}
            </tr>
          </thead>
          <tbody>
            {SURECLER.map((s) => {
              const grup = faaliyetler.filter((f) => f.surec === s);
              if (grup.length === 0) return null;
              return [
                <tr key={s} className="tc-ist-raci-grup"><th scope="rowgroup" colSpan={roller.length + 1}><span>{SUREC_ADI[s]}</span></th></tr>,
                ...grup.map((f) => (
                  <tr key={f.id}>
                    <th scope="row" className="tc-ist-raci-ilk">{f.ad}{f.aciklama && <small>{f.aciklama}</small>}</th>
                    {roller.map((r) => {
                      const h = hucre.get(`${f.id}:${r.id}`);
                      return <td key={r.id}><Harf harf={h?.harf ?? null} ozel={kapsamli && h?.kaynak === 'kapsam'} etiket={`${f.ad}, ${r.ad}`} /></td>;
                    })}
                  </tr>
                )),
              ];
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className="tc-ist-raci-ilk">Kişiler<small>Rolden</small></th>
              {roller.map((r) => (
                <td key={r.id}><span className="tc-ist-raci-kisiler">
                  {r.kisiler.slice(0, KISI_GOSTER).map((k) => <span key={k.id} className="tc-ist-raci-kisi">{k.ad}</span>)}
                  {r.kisiler.length > KISI_GOSTER && <span className="tc-ist-raci-kisi" title={r.kisiler.slice(KISI_GOSTER).map((k) => k.ad).join(', ')}>+{r.kisiler.length - KISI_GOSTER}</span>}
                </span></td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    );
  };

  return (
    <div className="tc-ist-bolum tc-ist-raci">
      <div className="tc-ist-raci-arac">
        <Secim etiket="Kapsam" value={kapsam} secenekler={kapsamSecenekleri} onChange={(o) => kapsamYaz(o.target.value)} />
        <Secim etiket="Süreç" value={surec} bosSecenek="Hepsi" secenekler={SURECLER.map((s) => ({ deger: s, baslik: SUREC_ADI[s] }))}
          onChange={(o) => surecYaz(o.target.value as RaciSureci | '')} />
        {duzenleyebilir && <Link className="tc-ist-raci-duzenle" to="/personel/raci"><Dugme simge="edit">Personel'de düzenle</Dugme></Link>}
      </div>
      <p className="tc-ist-raci-not"><Simge ad="help" boyut="k" />
        <span>Bilgi amaçlıdır, yetki vermez.{kapsamli ? ' Kapsamda yazılmamış hücre tesis matrisinden gelir.' : ''}</span>
      </p>
      <p className="tc-ist-raci-lejant">
        {(['R', 'A', 'C', 'I'] as const).map((h) => <span key={h}><Harf harf={h} ozel={false} etiket={h} /> {HARF_ADI[h]}</span>)}
        {kapsamli && <span><Harf harf="R" ozel etiket="Özel" /> Bu kapsama özel</span>}
      </p>
      {icerik()}
    </div>
  );
}
