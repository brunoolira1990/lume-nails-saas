import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_WORKING_HOURS,
  cloneWorkingHours,
  generateAvailableSlots,
  isWithinWorkingHours,
  normalizeWorkingHours,
  validateWorkingHours,
  weekdayKeyForDate,
  workingHoursSummary,
} from '../src/lib/workingHours.ts';

// 2026-12-11 é sexta; 12 sábado, 13 domingo, 14 segunda, 15 terça.
const NOW = new Date(2026, 11, 11, 8, 0); // sexta 11/12/2026, 08:00 local

test('padrão sem configuração: seg–sáb 9h–18h com pausa 12h–13h', () => {
  const slots = generateAvailableSlots({
    date: '2026-12-14',
    durationMinutes: 60,
    workingHours: null,
    now: NOW,
  });
  assert.equal(slots[0], '09:00');
  assert.ok(slots.includes('11:00')); // termina 12:00, antes da pausa
  assert.ok(!slots.includes('11:30')); // invadiria a pausa
  assert.ok(!slots.includes('12:00'));
  assert.ok(!slots.includes('12:30'));
  assert.ok(slots.includes('13:00'));
  assert.equal(slots[slots.length - 1], '17:00'); // 60 min terminando às 18:00
});

test('dia fechado (domingo no padrão) não oferece horário', () => {
  assert.deepEqual(
    generateAvailableSlots({ date: '2026-12-13', durationMinutes: 60, now: NOW }),
    []
  );
  assert.equal(isWithinWorkingHours('2026-12-13', '10:00', 60), false);
});

test('sábado aberto no padrão e domingo pode ser aberto pela dona', () => {
  assert.ok(
    generateAvailableSlots({ date: '2026-12-12', durationMinutes: 60, now: NOW }).length > 0
  );
  const hours = cloneWorkingHours(DEFAULT_WORKING_HOURS);
  hours.days.dom = { open: true, opensAt: '10:00', closesAt: '14:00', breakStart: null, breakEnd: null };
  assert.deepEqual(
    generateAvailableSlots({ date: '2026-12-13', durationMinutes: 60, workingHours: hours, now: NOW }),
    ['10:00', '10:30', '11:00', '11:30', '12:00', '12:30', '13:00']
  );
});

test('serviço longo no fim do dia só entra se terminar até o fechamento', () => {
  const slots = generateAvailableSlots({
    date: '2026-12-14',
    durationMinutes: 180,
    now: NOW,
  });
  assert.ok(slots.includes('09:00')); // 09:00–12:00, encosta na pausa
  assert.ok(!slots.includes('09:30')); // terminaria 12:30, dentro da pausa
  assert.ok(slots.includes('15:00')); // 15:00–18:00
  assert.ok(!slots.includes('15:30'));
  assert.equal(slots[slots.length - 1], '15:00');
});

test('horário passado no dia atual não é oferecido', () => {
  const slots = generateAvailableSlots({
    date: '2026-12-11',
    durationMinutes: 60,
    now: new Date(2026, 11, 11, 10, 15),
  });
  assert.ok(!slots.includes('09:00'));
  assert.ok(!slots.includes('10:00'));
  assert.equal(slots[0], '10:30');
});

test('data passada não oferece horário', () => {
  assert.deepEqual(
    generateAvailableSlots({ date: '2026-12-10', durationMinutes: 60, now: NOW }),
    []
  );
});

test('sobreposição com agendamento existente bloqueia, cancelado não', () => {
  const slots = generateAvailableSlots({
    date: '2026-12-15',
    durationMinutes: 60,
    now: NOW,
    busy: [
      { time: '09:00', durationMinutes: 120, status: 'agendado' }, // 09:00–11:00
      { time: '14:00', durationMinutes: 60, status: 'cancelado' },
    ],
  });
  assert.ok(!slots.includes('09:00'));
  assert.ok(!slots.includes('10:30')); // dentro do atendimento anterior
  assert.ok(slots.includes('11:00')); // encostado pode (sem respiro)
  assert.ok(slots.includes('14:00')); // cancelado não bloqueia
});

test('respiro entre atendimentos é respeitado dos dois lados', () => {
  const hours = cloneWorkingHours(DEFAULT_WORKING_HOURS);
  hours.bufferMinutes = 15;
  const slots = generateAvailableSlots({
    date: '2026-12-15',
    durationMinutes: 30,
    workingHours: hours,
    now: NOW,
    busy: [{ time: '10:00', durationMinutes: 60, status: 'agendado' }], // 10:00–11:00
  });
  assert.ok(!slots.includes('09:30')); // terminaria 10:00, sem respiro antes
  assert.ok(slots.includes('09:00')); // 09:00–09:30 + respiro até 09:45
  assert.ok(!slots.includes('11:00')); // precisa de respiro depois das 11:00
  assert.ok(slots.includes('11:30'));
});

test('intervalo de oferta configurável muda os inícios oferecidos', () => {
  const hours = cloneWorkingHours(DEFAULT_WORKING_HOURS);
  hours.slotIntervalMinutes = 60;
  const slots = generateAvailableSlots({
    date: '2026-12-14',
    durationMinutes: 45,
    workingHours: hours,
    now: NOW,
  });
  assert.deepEqual(slots.slice(0, 3), ['09:00', '10:00', '11:00']);
  assert.ok(!slots.includes('09:30'));
});

test('configuração inválida/ausente cai para o padrão sem quebrar', () => {
  assert.deepEqual(normalizeWorkingHours(null), DEFAULT_WORKING_HOURS);
  assert.deepEqual(normalizeWorkingHours('lixo'), DEFAULT_WORKING_HOURS);
  const partial = normalizeWorkingHours({
    days: { seg: { open: true, opensAt: '08:00', closesAt: '20:00', breakStart: null, breakEnd: null } },
    slotIntervalMinutes: 999,
    bufferMinutes: -5,
  });
  assert.equal(partial.days.seg.opensAt, '08:00');
  assert.equal(partial.days.ter.opensAt, '09:00'); // dia ausente = padrão
  assert.equal(partial.slotIntervalMinutes, 30);
  assert.equal(partial.bufferMinutes, 0);
});

test('validação da tela aponta fechamento antes da abertura e pausa fora', () => {
  const hours = cloneWorkingHours(DEFAULT_WORKING_HOURS);
  hours.days.seg = { open: true, opensAt: '18:00', closesAt: '09:00', breakStart: null, breakEnd: null };
  hours.days.ter = { open: true, opensAt: '09:00', closesAt: '18:00', breakStart: '07:00', breakEnd: '08:00' };
  const errors = validateWorkingHours(hours);
  assert.equal(errors.length, 2);
  assert.deepEqual(validateWorkingHours(DEFAULT_WORKING_HOURS), []);
});

test('dia da semana e resumo para a cliente', () => {
  assert.equal(weekdayKeyForDate('2026-12-13'), 'dom');
  assert.equal(weekdayKeyForDate('2026-12-14'), 'seg');
  assert.equal(weekdayKeyForDate('data-invalida'), null);
  assert.equal(workingHoursSummary(null), 'Segunda a sábado, das 09:00 às 18:00.');
});
