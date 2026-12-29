import { screen } from '@testing-library/react';
import type { AcilabilirKategori } from '#paylasilan/sozlesme/satin-alma-kategori.ts';
import type { TalepKategorileriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';

export const kategoriSecenegi = (onKod: string, ad: string, tur: AcilabilirKategori['tur'], ek: Partial<AcilabilirKategori> = {}): AcilabilirKategori =>
  ({ onKod, ad, aciklama: '', tur, siradakiNo: `${onKod}-2026-001`, sorumlu: null, ...ek });
export const URT = kategoriSecenegi('URT', 'Üretim', 'malzeme');
export const DOP = kategoriSecenegi('DOP', 'Hizmet', 'hizmet');
// Yılın genel projesi daha açılmamış: seçili gelir, kimliği olmadığı için istekte projeId null gider.
export const GENEL_PROJE = { id: null, kod: '26-URT-GEN', ad: 'Üretim ve fabrika genel' };
export const TKM = kategoriSecenegi('TKM', 'Takımhane', 'malzeme', { genelProje: GENEL_PROJE });
export const KLT = kategoriSecenegi('KLT', 'Kalite', 'ikisi', { genelProje: GENEL_PROJE });
export const kategoriCevabi = (...kategoriler: AcilabilirKategori[]): TalepKategorileriCevabi =>
  ({ kategoriler, acilamaNedeni: kategoriler.length === 0 ? 'Rolünüze açık talep kategorisi yok; Satın alma ayarlarından açılır.' : null });
// Kalite rolünün cevabı: tek kategori seçili gelir ve iki türü de açar; kategoriyi sınamayan form testleri bunu kullanır.
export const TEK_KATEGORI = kategoriCevabi(KLT);
// Tek kategori, liste gelince kendiliğinden seçilir; ondan önce basılan "Talebi gönder" kategori ister.
export const kategoriGeldi = () => screen.findByRole('button', { name: 'KLT · Kalite', pressed: true });
