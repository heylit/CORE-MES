import { useQuery } from '@tanstack/react-query';
import type { Gorev, ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { CokSatir } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { iptalEdilebilir } from './GorevIptalPenceresi.tsx';
import { atamaMetni, tarihMetni } from './gosterim.ts';

export interface KapanisGorevleri { acik: Gorev[]; toplam: number; damga: string | undefined }
// PRJ-59: `etkin` yalnız proje tamamlanırken. Veri gelene kadar undefined; kaydetme o sırada sunucuda durur.
export function useKapanisGorevleri(projeId: number, etkin: boolean): { veri: KapanisGorevleri | undefined; hata: unknown } {
  const sorgu = useQuery({
    queryKey: anahtarlar.yonetim(projeId), queryFn: () => api.get<ProjeYonetimiCevabi>(`/projeler/${String(projeId)}/yonetim`), enabled: etkin,
  });
  if (!etkin || sorgu.data === undefined) return { veri: undefined, hata: etkin && sorgu.isError ? sorgu.error : null };
  const acik = sorgu.data.gorevler.filter(iptalEdilebilir);
  return { veri: { acik, toplam: sorgu.data.acikGorevSayisi ?? acik.length, damga: sorgu.data.acikGorevDamgasi }, hata: null };
}

// Kapanan projenin açık görevi kimsenin listesinde görünmez; kişi neyi iptal ettiğini görerek kapatır. Sayıyı ve gerekçeyi sunucu da denetler.
export function KapanistaAcikGorevler({ gorevler, gerekce, degistir, hata }: {
  gorevler: ReturnType<typeof useKapanisGorevleri>; gerekce: string; degistir: (g: string) => void; hata: string | undefined;
}) {
  if (gorevler.hata !== null) return <p className="tc-form-tam tc-prj-hata" role="alert">{hataIletisi(gorevler.hata, 'Açık görevler alınamadı')}</p>;
  if (gorevler.veri === undefined) return <p className="tc-form-tam tc-prj-soluk">Açık görevler yükleniyor…</p>;
  const { acik, toplam } = gorevler.veri;
  if (toplam === 0) return null;
  return (
    <div className="tc-form-tam tc-prj-icerik">
      <p className="tc-prj-uyari-metin" role="status">
        {`${String(toplam)} açık görev iptal edilecek. İptal etmek istemiyorsanız projeyi açık bırakın.`}
      </p>
      {acik.length > 0 && (
        <ul className="tc-prj-iptal-liste" aria-label="Açık görevler">
          {acik.map((g) => (
            <li key={g.id}><strong>{g.ad}</strong> <span className="tc-prj-soluk">{`${atamaMetni(g.sorumluAd, g.yapanRolAd, 'Atanmadı')} · ${tarihMetni(g.planBitis)}`}</span></li>
          ))}
        </ul>
      )}
      {toplam > acik.length && <p className="tc-prj-uyari-metin">{`${String(toplam - acik.length)} görevi görme yetkiniz yok; onlar da iptal edilir.`}</p>}
      <CokSatir
        etiket="Görevleri iptal gerekçesi" required value={gerekce} maxLength={500} hata={hata}
        ipucu="En az 3 karakter; her görevin geçmişine yazılır. Görev silinmez." onChange={(e) => { degistir(e.target.value); }}
      />
    </div>
  );
}
