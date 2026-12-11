import type { ServiceItem } from '../types';

/**
 * Categorias de serviço e segmentos do estúdio.
 *
 * O Lume Nails nasceu para manicures, mas o catálogo é livre: nome, preço,
 * duração, descrição e categoria de cada serviço são texto editável pela
 * dona do estúdio (a coluna `category` em `servicos` já é texto no banco).
 * As listas abaixo são apenas sugestões — sobrancelha, limpeza de pele,
 * cílios, depilação, massagem ou qualquer outra função de beleza pode
 * cadastrar os próprios serviços e categorias sem depender de código novo.
 */
export interface ServiceCategorySuggestion {
  id: string;
  label: string;
}

export const SERVICE_CATEGORY_SUGGESTIONS: ServiceCategorySuggestion[] = [
  // Unhas (uso original)
  { id: 'manicure', label: 'Manicure & Gel' },
  { id: 'alongamento', label: 'Alongamento & Fibra' },
  { id: 'pedicure', label: 'Pedicure' },
  { id: 'combo', label: 'Combos' },
  { id: 'nailart', label: 'Nail Art & Extras' },
  { id: 'spa', label: 'Spa' },
  // Outras funções de beleza
  { id: 'sobrancelha', label: 'Sobrancelha' },
  { id: 'estetica_facial', label: 'Estética Facial' },
  { id: 'limpeza_de_pele', label: 'Limpeza de Pele' },
  { id: 'cilios', label: 'Cílios' },
  { id: 'depilacao', label: 'Depilação' },
  { id: 'massagem', label: 'Massagem & Bem-estar' },
  { id: 'cabelo', label: 'Cabelo' },
  { id: 'maquiagem', label: 'Maquiagem' },
  { id: 'outros', label: 'Outros' },
];

const CATEGORY_LABELS = new Map(
  SERVICE_CATEGORY_SUGGESTIONS.map((category) => [category.id, category.label])
);

/** Rótulo amigável da categoria; categorias livres aparecem como digitadas. */
export function serviceCategoryLabel(category: string): string {
  const key = category.trim().toLowerCase();
  return CATEGORY_LABELS.get(key) ?? category.trim();
}

/** Segmento principal do estúdio, escolhido (opcional) no cadastro. */
export const STUDIO_SEGMENTS = [
  { id: 'unhas', label: 'Unhas / manicure' },
  { id: 'sobrancelha', label: 'Sobrancelha' },
  { id: 'estetica_facial', label: 'Estética facial / limpeza de pele' },
  { id: 'cilios', label: 'Cílios' },
  { id: 'depilacao', label: 'Depilação' },
  { id: 'massagem', label: 'Massagem / bem-estar' },
  { id: 'cabelo', label: 'Cabelo' },
  { id: 'maquiagem', label: 'Maquiagem' },
  { id: 'varios', label: 'Vários serviços de beleza' },
  { id: 'outro', label: 'Outro' },
] as const;

export type StudioSegment = (typeof STUDIO_SEGMENTS)[number]['id'];

export function isStudioSegment(value: unknown): value is StudioSegment {
  return STUDIO_SEGMENTS.some((segment) => segment.id === value);
}

export function studioSegmentLabel(segment: string | undefined): string | undefined {
  return STUDIO_SEGMENTS.find((item) => item.id === segment)?.label;
}

type SuggestedService = Omit<ServiceItem, 'salonId'>;

function suggested(
  id: string,
  name: string,
  category: string,
  price: number,
  durationMinutes: number,
  description: string
): SuggestedService {
  return { id, name, category, price, durationMinutes, description, active: true, popular: true };
}

/**
 * Serviços de exemplo por segmento, para quem começa o teste fora das
 * unhas não cair num catálogo só de manicure. São exemplos editáveis:
 * a dona do estúdio ajusta nome, preço e duração na aba Serviços (e pode
 * excluir o que não faz). Para `unhas`, valem os serviços padrão atuais.
 */
export function suggestedServicesForSegment(segment: string | undefined): SuggestedService[] {
  switch (segment) {
    case 'sobrancelha':
      return [
        suggested('srv-sobrancelha-design', 'Design de Sobrancelha', 'sobrancelha', 40, 30, 'Mapeamento e modelagem de acordo com o formato do rosto.'),
        suggested('srv-sobrancelha-henna', 'Design com Henna', 'sobrancelha', 55, 45, 'Design completo com aplicação de henna para preencher e definir.'),
        suggested('srv-brow-lamination', 'Brow Lamination', 'sobrancelha', 90, 60, 'Alinhamento e volume dos fios com efeito natural e duradouro.'),
      ];
    case 'estetica_facial':
      return [
        suggested('srv-limpeza-pele', 'Limpeza de Pele Profunda', 'limpeza_de_pele', 120, 75, 'Higienização, extração, máscara calmante e finalização com proteção solar.'),
        suggested('srv-peeling', 'Peeling Facial', 'estetica_facial', 150, 60, 'Renovação da pele para manchas, textura e viço.'),
        suggested('srv-hidratacao-facial', 'Hidratação Facial', 'estetica_facial', 90, 50, 'Hidratação profunda para recuperar o brilho e a maciez da pele.'),
      ];
    case 'cilios':
      return [
        suggested('srv-cilios-extensao', 'Extensão de Cílios', 'cilios', 150, 120, 'Aplicação fio a fio ou volume, conforme o efeito desejado.'),
        suggested('srv-cilios-manutencao', 'Manutenção de Cílios', 'cilios', 80, 60, 'Reposição dos fios e revisão do alongamento.'),
        suggested('srv-lash-lifting', 'Lash Lifting', 'cilios', 100, 60, 'Curvatura e definição dos cílios naturais, sem extensão.'),
      ];
    case 'depilacao':
      return [
        suggested('srv-depilacao-perna', 'Depilação Perna Inteira', 'depilacao', 60, 45, 'Depilação com cera quente ou roll-on, com finalização calmante.'),
        suggested('srv-depilacao-virilha', 'Depilação Virilha', 'depilacao', 50, 30, 'Depilação delicada com produtos para pele sensível.'),
        suggested('srv-depilacao-axila', 'Depilação Axila', 'depilacao', 25, 15, 'Remoção rápida e cuidadosa dos pelos da axila.'),
      ];
    case 'massagem':
      return [
        suggested('srv-massagem-relaxante', 'Massagem Relaxante', 'massagem', 100, 60, 'Massagem corporal completa para aliviar tensão e estresse.'),
        suggested('srv-drenagem', 'Drenagem Linfática', 'massagem', 110, 60, 'Manobras suaves para reduzir inchaço e retenção de líquidos.'),
        suggested('srv-massagem-modeladora', 'Massagem Modeladora', 'massagem', 110, 50, 'Manobras intensas focadas em contorno corporal.'),
      ];
    case 'cabelo':
      return [
        suggested('srv-corte', 'Corte de Cabelo', 'cabelo', 60, 45, 'Corte personalizado com lavagem e finalização.'),
        suggested('srv-escova', 'Escova', 'cabelo', 50, 45, 'Escova modelada com proteção térmica.'),
        suggested('srv-hidratacao-capilar', 'Hidratação Capilar', 'cabelo', 80, 60, 'Tratamento de hidratação profunda para os fios.'),
      ];
    case 'maquiagem':
      return [
        suggested('srv-maquiagem-social', 'Maquiagem Social', 'maquiagem', 120, 60, 'Maquiagem completa para eventos, com preparação da pele.'),
        suggested('srv-maquiagem-noiva', 'Maquiagem de Noiva', 'maquiagem', 250, 90, 'Produção completa de noiva, com teste prévio a combinar.'),
      ];
    case 'varios':
    case 'outro':
      return [
        suggested('srv-exemplo-1', 'Serviço de Exemplo 1', 'outros', 50, 45, 'Edite este serviço com o nome, preço e duração do seu atendimento.'),
        suggested('srv-exemplo-2', 'Serviço de Exemplo 2', 'outros', 80, 60, 'Você pode cadastrar quantos serviços quiser, em qualquer categoria.'),
      ];
    default:
      return [];
  }
}
