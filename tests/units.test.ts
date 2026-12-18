import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bookingCandidates,
  defaultProfessional,
  defaultUnit,
  mapProfessionalFromDb,
  mapProfessionalToDb,
  mapUnitFromDb,
  mapUnitToDb,
  professionalDisplayName,
  professionalDoesService,
} from '../src/lib/units.ts';
import {
  isSlotBookedForProfessional,
  isSlotFreeForAnyProfessional,
} from '../src/lib/booking.ts';
import type { Profissional, SalonUnit } from '../src/types.ts';

const units: SalonUnit[] = [
  { id: 'un-1', name: 'Centro', active: true, isDefault: true },
  { id: 'un-2', name: 'Zona Leste', address: 'Rua B, 200', active: true },
  { id: 'un-3', name: 'Fechada', active: false },
];

const professionals: Profissional[] = [
  {
    id: 'pr-dona',
    salonId: 'salao-1',
    unitId: 'un-1',
    name: 'Dona',
    serviceIds: [],
    active: true,
    isDefault: true,
  },
  {
    id: 'pr-ana',
    salonId: 'salao-1',
    unitId: 'un-1',
    name: 'Ana',
    serviceIds: ['srv-unha'],
    active: true,
  },
  {
    id: 'pr-bia',
    salonId: 'salao-1',
    unitId: 'un-2',
    name: 'Bia',
    serviceIds: ['srv-cilios'],
    active: true,
  },
  {
    id: 'pr-inativa',
    salonId: 'salao-1',
    unitId: 'un-1',
    name: 'Inativa',
    serviceIds: [],
    active: false,
  },
];

test('unidade padrão é a marcada; sem marca, a primeira ativa', () => {
  assert.equal(defaultUnit(units)?.id, 'un-1');
  assert.equal(
    defaultUnit([
      { id: 'a', name: 'A', active: false },
      { id: 'b', name: 'B', active: true },
    ])?.id,
    'b'
  );
  assert.equal(defaultUnit([]), null);
});

test('profissional padrão é a dona, preferindo a da unidade', () => {
  assert.equal(defaultProfessional(professionals)?.id, 'pr-dona');
  assert.equal(defaultProfessional(professionals, 'un-2')?.id, 'pr-bia');
});

test('lista de serviços vazia = atende todos os serviços', () => {
  assert.equal(professionalDoesService(professionals[0], 'srv-qualquer'), true);
  assert.equal(professionalDoesService(professionals[1], 'srv-unha'), true);
  assert.equal(professionalDoesService(professionals[1], 'srv-cilios'), false);
  assert.equal(professionalDoesService(professionals[1], null), true);
});

test('candidatas: unidade escolhida + serviço + só ativas', () => {
  const centro = bookingCandidates(units, professionals, {
    unitId: 'un-1',
    serviceId: 'srv-unha',
  });
  assert.equal(centro.unit?.id, 'un-1');
  assert.deepEqual(
    centro.professionals.map((p) => p.id).sort(),
    ['pr-ana', 'pr-dona']
  );

  const leste = bookingCandidates(units, professionals, {
    unitId: 'un-2',
    serviceId: 'srv-unha',
  });
  // Bia só faz cílios: ninguém atende unha na Zona Leste.
  assert.deepEqual(leste.professionals, []);

  const semUnidade = bookingCandidates(units, professionals, {
    serviceId: 'srv-cilios',
  });
  // Sem unidade escolhida, vale a padrão (Centro) — Bia não entra.
  assert.equal(semUnidade.unit?.id, 'un-1');
  assert.deepEqual(
    semUnidade.professionals.map((p) => p.id),
    ['pr-dona']
  );
});

test('nome de exibição junta profissional e unidade', () => {
  assert.equal(professionalDisplayName(professionals[2], units), 'Bia — Zona Leste');
  assert.equal(
    professionalDisplayName({ ...professionals[2], unitId: undefined }, units),
    'Bia'
  );
});

test('mapeadores unidade/profissional fazem ida e volta', () => {
  const unit = mapUnitFromDb(mapUnitToDb(units[1], 'salao-1'));
  assert.equal(unit.id, 'un-2');
  assert.equal(unit.name, 'Zona Leste');
  assert.equal(unit.address, 'Rua B, 200');
  assert.equal(unit.salonId, 'salao-1');

  const professional = mapProfessionalFromDb(
    mapProfessionalToDb(professionals[1], 'salao-1')
  );
  assert.equal(professional.id, 'pr-ana');
  assert.equal(professional.unitId, 'un-1');
  assert.deepEqual(professional.serviceIds, ['srv-unha']);
  assert.equal(professional.isDefault, false);
});

// ---------------------------------------------------------------------------
// Trava de conflito POR PROFISSIONAL
// ---------------------------------------------------------------------------

const busy = [
  {
    date: '2026-12-20',
    time: '09:00',
    durationMinutes: 60,
    status: 'agendado' as const,
    professionalId: 'pr-ana',
  },
  {
    date: '2026-12-20',
    time: '14:00',
    durationMinutes: 60,
    status: 'cancelado' as const,
    professionalId: 'pr-ana',
  },
];

test('mesmo horário com profissional diferente está livre', () => {
  assert.equal(
    isSlotBookedForProfessional(busy, '2026-12-20', '09:00', 45, 'pr-bia'),
    false
  );
  assert.equal(
    isSlotBookedForProfessional(busy, '2026-12-20', '09:00', 45, 'pr-ana'),
    true
  );
});

test('cancelado não bloqueia e sobreposição parcial bloqueia', () => {
  assert.equal(
    isSlotBookedForProfessional(busy, '2026-12-20', '14:00', 45, 'pr-ana'),
    false
  );
  assert.equal(
    isSlotBookedForProfessional(busy, '2026-12-20', '09:30', 45, 'pr-ana'),
    true
  );
});

test('atendimento legado (sem profissional) bloqueia todas', () => {
  const legacy = [
    {
      date: '2026-12-20',
      time: '10:00',
      durationMinutes: 60,
      status: 'agendado' as const,
      professionalId: null,
    },
  ];
  assert.equal(
    isSlotBookedForProfessional(legacy, '2026-12-20', '10:00', 45, 'pr-bia'),
    true
  );
});

test('sem preferência: basta uma profissional livre', () => {
  assert.equal(
    isSlotFreeForAnyProfessional(busy, '2026-12-20', '09:00', 45, ['pr-ana', 'pr-bia']),
    true
  );
  assert.equal(
    isSlotFreeForAnyProfessional(busy, '2026-12-20', '09:00', 45, ['pr-ana']),
    false
  );
  assert.equal(
    isSlotFreeForAnyProfessional(busy, '2026-12-20', '09:00', 45, []),
    false
  );
});
