import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SERVICE_CATEGORY_SUGGESTIONS,
  serviceCategoryLabel,
  studioSegmentLabel,
  suggestedServicesForSegment,
} from '../src/lib/serviceCategories.ts';

test('categorias sugeridas incluem unhas e outras funções de beleza', () => {
  const ids = SERVICE_CATEGORY_SUGGESTIONS.map((category) => category.id);
  for (const id of ['manicure', 'alongamento', 'sobrancelha', 'limpeza_de_pele', 'cilios', 'depilacao', 'massagem']) {
    assert.ok(ids.includes(id), `categoria ${id} deveria ser sugerida`);
  }
});

test('categoria livre aparece como a dona do estúdio digitou', () => {
  assert.equal(serviceCategoryLabel('sobrancelha'), 'Sobrancelha');
  assert.equal(serviceCategoryLabel('Bronzeamento'), 'Bronzeamento');
});

test('segmento de sobrancelha sugere serviços de sobrancelha, não de unha', () => {
  const services = suggestedServicesForSegment('sobrancelha');
  assert.ok(services.length >= 2);
  assert.ok(services.every((service) => service.category === 'sobrancelha'));
  assert.ok(services.some((service) => service.name.includes('Sobrancelha')));
});

test('limpeza de pele entra pelo segmento de estética facial', () => {
  const services = suggestedServicesForSegment('estetica_facial');
  assert.ok(services.some((service) => service.name.includes('Limpeza de Pele')));
  assert.equal(studioSegmentLabel('estetica_facial'), 'Estética facial / limpeza de pele');
});

test('unhas e segmento desconhecido mantêm o catálogo padrão atual', () => {
  assert.deepEqual(suggestedServicesForSegment('unhas'), []);
  assert.deepEqual(suggestedServicesForSegment(undefined), []);
});
