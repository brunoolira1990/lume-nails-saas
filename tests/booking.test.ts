import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSlotBooked, overlaps } from '../src/lib/booking.ts';

const existing = [
  { date: '2026-12-15', time: '09:00', durationMinutes: 120, status: 'agendado' as const },
  { date: '2026-12-15', time: '14:30', durationMinutes: 60, status: 'cancelado' as const },
];

test('mesmo horário está ocupado', () => {
  assert.equal(isSlotBooked(existing, '2026-12-15', '09:00', 45), true);
});

test('horário dentro da duração do atendimento anterior está ocupado', () => {
  // Alongamento 09:00–11:00 bloqueia 10:30, mesmo sem começar no mesmo horário.
  assert.equal(isSlotBooked(existing, '2026-12-15', '10:30', 45), true);
});

test('horário livre e outro dia estão livres', () => {
  assert.equal(isSlotBooked(existing, '2026-12-15', '13:00', 45), false);
  assert.equal(isSlotBooked(existing, '2026-12-16', '09:00', 45), false);
});

test('agendamento cancelado não bloqueia o horário', () => {
  assert.equal(isSlotBooked(existing, '2026-12-15', '14:30', 45), false);
});

test('atendimentos encostados não conflitam', () => {
  assert.equal(overlaps('09:00', 90, '10:30', 45), false);
  assert.equal(overlaps('09:00', 91, '10:30', 45), true);
});
