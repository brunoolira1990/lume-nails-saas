/**
 * Portal por área do estúdio.
 *
 * O Lume nasceu para manicures, mas atende sobrancelha, estética facial,
 * cílios, depilação, massagem, cabelo e maquiagem. Quem não é de unhas
 * não vê esmalteca, simulador, formato de unha nem dicas de alongamento:
 * os textos do portal falam da área dela. Segmento ausente/desconhecido
 * mantém o comportamento atual (unhas), para não mudar estúdio antigo.
 */
export interface PortalArea {
  segment: string;
  isNails: boolean;
  /** Rótulo curto da área, ex.: "Sobrancelha". */
  label: string;
  heroTitle: string;
  careTitle: string;
  careIntro: string;
  careTips: Array<{ title: string; text: string }>;
  /** Prêmio do cartão fidelidade, sem prometer item de outra área. */
  loyaltyPrize: string;
}

const NAILS: PortalArea = {
  segment: 'unhas',
  isNails: true,
  label: 'Unhas / manicure',
  heroTitle: 'Agende seu momento de cuidado',
  careTitle: 'Guia de Cuidados',
  careIntro:
    'Dicas essenciais para prolongar a vida útil do seu alongamento e manter o brilho intacto.',
  careTips: [
    {
      title: 'Unha não é ferramenta',
      text: 'Evite abrir latinhas de refrigerante, caixas ou raspar etiquetas com a ponta das unhas. Use sempre a polpa dos dedos.',
    },
    {
      title: 'Use luvas para limpeza',
      text: 'Produtos químicos agressivos como água sanitária, desengordurantes e solventes enfraquecem o gel e tiram o brilho.',
    },
    {
      title: 'Hidratação diária',
      text: 'Aplique óleo hidratante nas cutículas todas as noites. Isso previne o ressecamento da pele e mantém o contorno impecável.',
    },
    {
      title: 'Não arranque com os dentes!',
      text: 'Arrancar o gel na força remove camadas da sua unha natural. Em caso de quebra ou descolamento, venha fazer uma manutenção segura.',
    },
  ],
  loyaltyPrize: 'R$ 30 de desconto ou Nail Art completa de cortesia',
};

function area(
  segment: string,
  label: string,
  careIntro: string,
  careTips: PortalArea['careTips']
): PortalArea {
  return {
    segment,
    isNails: false,
    label,
    heroTitle: 'Agende seu momento de cuidado',
    careTitle: 'Guia de Cuidados',
    careIntro,
    careTips,
    loyaltyPrize: 'um benefício especial combinado com o estúdio',
  };
}

const AREAS: Record<string, PortalArea> = {
  unhas: NAILS,
  sobrancelha: area('sobrancelha', 'Sobrancelha',
    'Dicas para manter o design bonito e os fios saudáveis até a próxima manutenção.',
    [
      { title: 'Não mexa em casa', text: 'Evite tirar fios sozinha entre uma sessão e outra: isso pode quebrar o desenho feito no estúdio.' },
      { title: 'Hidrate os fios', text: 'Um óleo ou sérum leve nos fios ajuda a manter brilho e maciez.' },
      { title: 'Cuidado com produtos fortes', text: 'Ácidos e esfoliantes na região podem irritar a pele recém-atendida. Pergunte no estúdio o que pode usar.' },
      { title: 'Respeite a manutenção', text: 'Voltar no prazo combinado mantém o formato sempre alinhado.' },
    ]),
  estetica_facial: area('estetica_facial', 'Estética facial / limpeza de pele',
    'Dicas para cuidar da pele depois do atendimento e manter o resultado.',
    [
      { title: 'Proteção solar todo dia', text: 'Depois de procedimentos faciais, o protetor solar é indispensável para evitar manchas.' },
      { title: 'Nada de espremer', text: 'Não aperte cravos e espinhas em casa: isso inflama e pode marcar a pele.' },
      { title: 'Hidratação e água', text: 'Mantenha a hidratação da pele e beba água ao longo do dia.' },
      { title: 'Avise sobre produtos', text: 'Conte ao estúdio quais produtos e remédios você usa, para o atendimento ser seguro.' },
    ]),
  cilios: area('cilios', 'Cílios',
    'Dicas para seus cílios durarem bonitos até a manutenção.',
    [
      { title: 'Evite molhar no início', text: 'Nas primeiras horas após a aplicação, evite água, vapor e sauna, conforme a orientação do estúdio.' },
      { title: 'Sem rímel à prova d’água', text: 'Produtos oleosos e rímel à prova d’água reduzem a durabilidade da extensão.' },
      { title: 'Escove com cuidado', text: 'Use a escovinha própria, com leveza, para manter os fios alinhados.' },
      { title: 'Não puxe os fios', text: 'Arrancar a extensão pode levar o cílio natural junto. Para remover, volte ao estúdio.' },
    ]),
  depilacao: area('depilacao', 'Depilação',
    'Dicas para a pele ficar macia e sem irritação depois da depilação.',
    [
      { title: 'Hidrate a pele', text: 'Hidratante diário ajuda a evitar pelos encravados e ressecamento.' },
      { title: 'Esfoliação leve', text: 'Esfolie com suavidade alguns dias depois, sem agredir a pele recém-depilada.' },
      { title: 'Evite sol logo depois', text: 'Pele recém-depilada está sensível: evite sol forte e use proteção.' },
      { title: 'Roupas leves', text: 'Prefira tecidos leves nas primeiras horas para não irritar a região.' },
    ]),
  massagem: area('massagem', 'Massagem / bem-estar',
    'Dicas para prolongar a sensação de bem-estar depois da sessão.',
    [
      { title: 'Beba água', text: 'Hidratar-se depois da massagem ajuda o corpo a se recuperar.' },
      { title: 'Descanse', text: 'Se puder, pegue leve nas horas seguintes e aproveite o relaxamento.' },
      { title: 'Alongue-se', text: 'Alongamentos leves no dia a dia ajudam a manter o corpo solto.' },
      { title: 'Conte como se sentiu', text: 'Avise o estúdio sobre dores ou pontos de tensão para ajustar a próxima sessão.' },
    ]),
  cabelo: area('cabelo', 'Cabelo',
    'Dicas para manter o cabelo bonito e saudável entre uma visita e outra.',
    [
      { title: 'Proteção térmica', text: 'Antes de secador e chapinha, use protetor térmico.' },
      { title: 'Hidratação em dia', text: 'Máscara de hidratação semanal mantém maciez e brilho.' },
      { title: 'Corte de manutenção', text: 'Aparar as pontas no prazo evita quebra e pontas duplas.' },
      { title: 'Produtos certos', text: 'Use produtos indicados para o seu tipo de fio; pergunte no estúdio.' },
    ]),
  maquiagem: area('maquiagem', 'Maquiagem',
    'Dicas para a maquiagem durar e a pele ficar saudável.',
    [
      { title: 'Pele preparada', text: 'Limpar e hidratar a pele antes faz a maquiagem durar muito mais.' },
      { title: 'Não durma maquiada', text: 'Remova tudo antes de dormir para a pele respirar.' },
      { title: 'Retoque com leveza', text: 'Papel matificante e um pouco de pó resolvem o brilho sem pesar.' },
      { title: 'Validade dos produtos', text: 'Confira a validade de bases, máscaras e batons.' },
    ]),
  varios: area('varios', 'Beleza e bem-estar',
    'Dicas gerais para cuidar de você entre um atendimento e outro.',
    [
      { title: 'Chegue no horário', text: 'Chegar no horário garante seu atendimento completo, sem correria.' },
      { title: 'Avise se não puder vir', text: 'Desmarcar com antecedência libera o horário para outra cliente.' },
      { title: 'Conte suas preferências', text: 'Fale o que você gosta e o que não gosta: o atendimento fica do seu jeito.' },
      { title: 'Pergunte sem vergonha', text: 'Dúvida sobre cuidado em casa? Pergunte no estúdio antes de sair.' },
    ]),
};

AREAS.outro = { ...AREAS.varios, segment: 'outro', label: 'Beleza e bem-estar' };

/** Área do portal a partir do segmento gravado no estúdio. */
export function portalAreaForSegment(segment: string | null | undefined): PortalArea {
  const key = String(segment ?? '').trim().toLowerCase();
  return AREAS[key] ?? NAILS;
}

/** Esmalteca/simulador/formato de unha só para estúdio de unhas. */
export function showsNailFeatures(segment: string | null | undefined): boolean {
  return portalAreaForSegment(segment).isNails;
}
