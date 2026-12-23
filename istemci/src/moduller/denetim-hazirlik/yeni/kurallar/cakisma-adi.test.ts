import { describe, expect, it } from 'vitest';
import { bosProfil, yeniDenetim } from '../normalize.ts';
import type { Depo, Profil } from '../tipler.ts';
import type { Cakisma, Yol } from './birlestir.ts';
import { cakismaMetni } from './cakisma-adi.ts';

const depo = (f: (p: Profil) => void): Depo => { const p = bosProfil(); f(p); return { active: 'p1', order: ['p1'], data: { p1: p }, lastBackup: 0 }; };
const cakisma = (yol: Yol, benim: unknown, tur: Cakisma['tur'] = 'alan'): Cakisma => ({ anahtar: '', tur, parcalar: [{ yol: ['data', 'p1', ...yol], benim }] });

describe('cakismaMetni', () => {
  it('puan, madde ve soruyla; boş değer "Boş" yazılır', () => {
    const m = cakismaMetni(depo((p) => { p.pw.iso9001.ans['c41'] = '3'; }), cakisma(['pw', 'iso9001', 'ans', 'c41'], undefined));
    expect(m.yer).toMatch(/^ISO 9001.* · Puan · 4\.1 /);
    expect([m.benim, m.kayittaki]).toEqual(['Boş', '3 · Tam uygun']);
  });

  it('puanla not aynı satırdadır', () => {
    const c = cakisma(['pw', 'iso9001', 'ans', 'c41'], '0');
    c.parcalar.push({ yol: ['data', 'p1', 'pw', 'iso9001', 'notes', 'c41'], benim: 'kanıt yok' });
    expect(cakismaMetni(depo((p) => { p.pw.iso9001.ans['c41'] = '3'; }), c)).toMatchObject({ benim: '0 · Kanıt yok · Not: kanıt yok', kayittaki: '3 · Tam uygun · Not: Boş' });
  });

  it('kayıt kendi adıyla ve tarihiyle, alan ve seçenek Türkçe yazılır; iç anahtar görünmez', () => {
    const d = depo((p) => { p.audits = [yeniDenetim({ id: 'a1', type: '1. gözetim', date: '2027-01-10', status: 'plan' })]; p.kys.items['b1'] = { st: 1, date: '', code: '', rev: '', owner: '', note: '' }; });
    expect(cakismaMetni(d, cakisma(['audits', '#a1', 'status'], 'done'))).toEqual({ yer: 'Takvim kaydı · 1. gözetim, 10 Ocak 2027 · Durum', benim: 'Yapıldı', kayittaki: 'Planlandı' });
    expect(cakismaMetni(d, cakisma(['pw', 'iso9001', 'oz', 'cur', 'items', 'c41'], { v: '2', n: 'dosyada' }, 'kapandi')).benim).toBe('Puan: 2 · Uygun · Not: dosyada');
    expect(cakismaMetni(d, cakisma(['audits', '#a1'], undefined, 'silinmedi')).benim).toBe('Sildiniz');
    expect(cakismaMetni(d, cakisma(['kys', 'logo'], 'data:image/png;base64,AAAA')).benim).toBe('Görsel');
  });
});
