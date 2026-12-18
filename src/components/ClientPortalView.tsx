import React, { useEffect, useState } from 'react';
import { Appointment, Client, Profissional, Salon, SalonUnit, ServiceItem } from '../types';
import { formatCurrency, formatDateBR, getWhatsAppUrl } from '../utils/formatters';
import {
  fetchPublicBusySlots,
  fetchPublicSalonBranding,
  fetchPublicSalonBrandingBySlug,
  fetchPublicSalonServices,
  fetchPublicSalonWorkingHours,
  fetchPublicSalonPlan,
  fetchPublicSalonTeam,
  publicBookAppointment,
  type PublicSalonTeam,
  fetchMyAppointments,
  cancelMyAppointment,
  type MyAppointment,
  type PublicBusySlot,
} from '../lib/supabase';
import {
  isSlotBooked as isSlotBookedByOverlap,
  isSlotBookedForProfessional,
  isSlotFreeForAnyProfessional,
  type ProfessionalBusySlot,
} from '../lib/booking';
import {
  bookingCandidates,
  defaultUnit,
  professionalDisplayName,
  professionalDoesService,
} from '../lib/units';
import {
  generateAvailableSlots,
  isWithinWorkingHours,
  localDateString,
  normalizeWorkingHours,
  weekdayKeyForDate,
  workingHoursSummary,
} from '../lib/workingHours';
import { BrandLogo } from './BrandLogo';
import { PlanLockedView } from './PlanLockedView';
import { hasFeature } from '../lib/plans';
import { newId } from '../lib/ids';
import { isPublicPortalBooking } from '../lib/portalBooking';
import { portalAreaForSegment } from '../lib/portalArea';
import {
  CANCEL_RULE_TEXT,
  canCancelOnline,
  futureAppointmentsForPhone,
  isValidClientPhone,
} from '../lib/myAppointments';
import {
  Calendar,
  Clock,
  CheckCircle2,
  Sparkles,
  Phone,
  Heart,
  Gift,
  ShieldCheck,
  Search,
  ArrowLeft,
  ChevronRight,
  Info,
  Share2,
} from 'lucide-react';

interface ClientPortalViewProps {
  services: ServiceItem[];
  appointments: Appointment[];
  clients: Client[];
  /** Salão da sessão logada (nome/logo/contato exibidos no portal). */
  salon?: Pick<Salon, 'id' | 'name' | 'logoUrl' | 'phone' | 'address' | 'workingHours' | 'plan' | 'segment'> | null;
  /** Salão identificado no link público (?slug=...), para visitantes sem login. */
  salonSlug?: string;
  /** Compatibilidade com links antigos (?salao=<id>). */
  salonId?: string;
  /**
   * Equipe da prévia interna (sem slug): unidades/profissionais da sessão.
   * No link público a equipe vem da RPC `public_salon_team`.
   */
  units?: SalonUnit[];
  professionals?: Profissional[];
  initialSelectedServiceId?: string;
  onBookAppointment: (appointment: Appointment, clientData: Partial<Client>) => void;
  onBackToHome: () => void;
  onGoToManicurePanel: () => void;
  onShareClientLink?: () => void;
}

export const ClientPortalView: React.FC<ClientPortalViewProps> = ({
  services,
  appointments,
  clients,
  salon,
  salonId,
  salonSlug,
  units: previewUnits,
  professionals: previewProfessionals,
  initialSelectedServiceId,
  onBookAppointment,
  onBackToHome,
  onGoToManicurePanel,
  onShareClientLink,
}) => {
  type ClientTab = 'agendar' | 'meus-horarios' | 'fidelidade' | 'cuidados';
  const [activeTab, setActiveTab] = useState<ClientTab>('agendar');

  // Identidade do estúdio (nome, logo e contato). Logada: vem da sessão;
  // link público: RPC pública. Sem dado preenchido, fica vazio (sem fallback fake).
  const [branding, setBranding] = useState<{
    name: string;
    logoUrl?: string;
    phone?: string;
    address?: string;
    segment?: string;
  } | null>(
    salon
      ? {
          name: salon.name,
          logoUrl: salon.logoUrl,
          phone: salon.phone,
          address: salon.address,
          segment: salon.segment,
        }
      : null
  );

  useEffect(() => {
    const slug = salonSlug?.trim();
    const id = salonId?.trim();
    // Com slug na rota, a identidade é a do estúdio do link (RPC pública),
    // mesmo com a dona logada no mesmo navegador — a sessão dela pode ser
    // de outro estúdio. Sem slug, vale a sessão.
    if (!slug && salon) {
      setBranding({
        name: salon.name,
        logoUrl: salon.logoUrl,
        phone: salon.phone,
        address: salon.address,
        segment: salon.segment,
      });
      return;
    }

    const request = slug
      ? fetchPublicSalonBrandingBySlug(slug)
      : id
        ? fetchPublicSalonBranding(id)
        : null;
    if (!request) {
      setBranding(
        salon
          ? {
              name: salon.name,
              logoUrl: salon.logoUrl,
              phone: salon.phone,
              address: salon.address,
              segment: salon.segment,
            }
          : null
      );
      return;
    }

    let active = true;
    void request.then((result) => {
      if (!active) return;
      if (result) {
        setBranding({
          name: result.name,
          logoUrl: result.logoUrl,
          phone: result.phone,
          address: result.address,
          segment: result.segment,
        });
      } else if (salon) {
        setBranding({
          name: salon.name,
          logoUrl: salon.logoUrl,
          phone: salon.phone,
          address: salon.address,
        });
      }
    });

    return () => {
      active = false;
    };
  }, [salon?.name, salon?.logoUrl, salon?.phone, salon?.address, salon?.segment, salonId, salonSlug]);

  const studioName = branding?.name?.trim() || 'Lume Nails';
  const studioLogoUrl = branding?.logoUrl;
  const studioAddress = branding?.address?.trim() || '';
  const studioPhone = branding?.phone?.trim() || '';
  // Área do estúdio: adapta textos e esconde o que é só de unhas
  // (formato de unha, dicas de alongamento) de quem atende outra área.
  const area = portalAreaForSegment(branding?.segment ?? salon?.segment);

  // Título da aba e descrição com a marca do salão (não o nome técnico do app).
  useEffect(() => {
    const brand = branding?.name?.trim();
    if (!brand) return;

    const previousTitle = document.title;
    const meta = document.querySelector('meta[name="description"]');
    const previousDescription = meta?.getAttribute('content') ?? null;
    const description = `Agende seu horário na ${brand} pelo portal online: procedimentos, horários, cartão fidelidade e dicas de cuidados.`;

    document.title = `${brand} - Lume Nails`;
    if (meta) meta.setAttribute('content', description);

    return () => {
      document.title = previousTitle;
      if (meta && previousDescription !== null) meta.setAttribute('content', previousDescription);
    };
  }, [branding?.name]);
  const studioWhatsAppUrl = (text: string) =>
    studioPhone ? getWhatsAppUrl(studioPhone, text) : '';
  const studioReviewsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    [studioName, studioAddress].filter(Boolean).join(' ')
  )}`;

  // Link público (/cliente/<slug>): serviços, horários e a gravação vêm
  // do banco pelas RPCs públicas — SEMPRE que há slug, mesmo com a dona
  // logada no mesmo navegador (aba nova restaura a sessão dela; exigir
  // "sem login" fazia o agendamento cair no caminho local, mostrar
  // confirmação e nunca chegar à agenda). "Ver como Cliente" também
  // abre essa rota, então a prévia se comporta igual ao link real.
  // Só sem slug (prévia interna) vale o catálogo/gravação da sessão.
  const isPublicBooking = isPublicPortalBooking(salonSlug);
  const [publicServices, setPublicServices] = useState<ServiceItem[] | null>(null);
  const [publicServicesLoaded, setPublicServicesLoaded] = useState(false);
  const [publicServicesError, setPublicServicesError] = useState(false);
  const [publicReloadNonce, setPublicReloadNonce] = useState(0);
  const [publicBusySlots, setPublicBusySlots] = useState<PublicBusySlot[]>([]);
  const [publicBusyLoadedFor, setPublicBusyLoadedFor] = useState<string | null>(null);
  const [publicWorkingHours, setPublicWorkingHours] = useState<Salon['workingHours']>(null);
  const [publicWorkingHoursLoaded, setPublicWorkingHoursLoaded] = useState(false);
  const [publicPlan, setPublicPlan] = useState<Salon['plan']>(undefined);
  const [publicPlanLoaded, setPublicPlanLoaded] = useState(false);
  const [publicTeam, setPublicTeam] = useState<PublicSalonTeam | null>(null);
  const [publicTeamLoaded, setPublicTeamLoaded] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const [bookingSubmitting, setBookingSubmitting] = useState(false);

  useEffect(() => {
    if (!isPublicBooking || !salonSlug) return;
    let active = true;
    setPublicServicesLoaded(false);
    setPublicServicesError(false);
    setPublicWorkingHoursLoaded(false);
    setPublicPlanLoaded(false);
    setPublicTeamLoaded(false);
    void fetchPublicSalonWorkingHours(salonSlug).then((result) => {
      if (!active) return;
      setPublicWorkingHours(result);
      setPublicWorkingHoursLoaded(true);
    });
    void fetchPublicSalonPlan(salonSlug).then((result) => {
      if (!active) return;
      if (result) setPublicPlan(result);
      setPublicPlanLoaded(true);
    });
    void fetchPublicSalonServices(salonSlug).then((result) => {
      if (!active) return;
      // null = falha ao carregar (não é "estúdio sem serviços").
      setPublicServices(result);
      setPublicServicesError(result === null);
      setPublicServicesLoaded(true);
    });
    void fetchPublicSalonTeam(salonSlug).then((result) => {
      if (!active) return;
      // null/vazio = plano sem a função ou migração pendente: o portal
      // segue o fluxo de sempre, sem as escolhas de equipe.
      setPublicTeam(result);
      setPublicTeamLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [isPublicBooking, salonSlug, publicReloadNonce]);

  // Booking Form State
  const effectiveServices = isPublicBooking ? (publicServices ?? []) : services;
  const activeServices = effectiveServices.filter((s) => s.active);
  const isExtraService = (s: ServiceItem) =>
    s.category === 'nailart' ||
    s.id === 'srv-remocao' ||
    /remo[cç][aã]o/i.test(s.name);
  const mainServices = activeServices.filter((s) => !isExtraService(s));
  const extraServices = activeServices.filter(isExtraService);
  const [selectedServiceId, setSelectedServiceId] = useState<string>(
    initialSelectedServiceId || ''
  );
  const [selectedExtraIds, setSelectedExtraIds] = useState<string[]>([]);
  const [date, setDate] = useState<string>(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return localDateString(tomorrow);
  });
  const [time, setTime] = useState<string>('');
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [preferredShape, setPreferredShape] = useState('');
  const [notes, setNotes] = useState('');
  const [bookingSuccess, setBookingSuccess] = useState<Appointment | null>(null);
  // Equipe (Premium+): unidade escolhida e profissional ('' = sem preferência).
  const [selectedUnitId, setSelectedUnitId] = useState('');
  const [selectedProfessionalId, setSelectedProfessionalId] = useState('');

  // Search by Phone State for "Meus Horários"
  const [searchPhone, setSearchPhone] = useState('');
  const [foundAppointments, setFoundAppointments] = useState<MyAppointment[] | null>(null);
  const [myError, setMyError] = useState('');
  const [myMessage, setMyMessage] = useState('');
  const [searchingMine, setSearchingMine] = useState(false);
  const [cancelingId, setCancelingId] = useState<string | null>(null);

  useEffect(() => {
    if (mainServices.length === 0) return;
    if (!mainServices.some((service) => service.id === selectedServiceId)) {
      setSelectedServiceId(mainServices[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicServices]);

  useEffect(() => {
    if (!isPublicBooking || !salonSlug) return;
    let active = true;
    setPublicBusyLoadedFor(null);
    void fetchPublicBusySlots(salonSlug, date).then((result) => {
      if (!active) return;
      if (result) setPublicBusySlots(result);
      setPublicBusyLoadedFor(date);
    });
    return () => {
      active = false;
    };
  }, [isPublicBooking, salonSlug, date, publicReloadNonce]);

  // Calculate totals
  const mainService =
    effectiveServices.find((s) => s.id === selectedServiceId) || mainServices[0] || effectiveServices[0];
  const selectedExtras = effectiveServices.filter((s) => selectedExtraIds.includes(s.id));
  const totalPrice = (mainService?.price || 0) + selectedExtras.reduce((acc, s) => acc + s.price, 0);
  const totalDuration = (mainService?.durationMinutes || 0) + selectedExtras.reduce((acc, s) => acc + s.durationMinutes, 0);

  // Horários oferecidos: só dentro do funcionamento do estúdio (dias,
  // abertura/fechamento e pausa configurados pela dona; sem configuração,
  // padrão seg–sáb 9h–18h), cabendo a duração do serviço, sem sobrepor
  // agendamento existente e sem horário passado no dia atual.
  const effectiveWorkingHours = isPublicBooking
    ? (publicWorkingHours ?? null)
    : (salon?.workingHours ?? publicWorkingHours ?? null);

  // Equipe (Premium+): no link público a equipe vem da RPC; na prévia
  // interna, das props da sessão. Sem plano com a função (ou sem equipe
  // cadastrada), teamEnabled=false e tudo segue o fluxo de sempre.
  const planForTeam = isPublicBooking
    ? (publicPlan ?? salon?.plan)
    : (salon?.plan ?? publicPlan);
  const teamUnits: SalonUnit[] = isPublicBooking
    ? (publicTeam?.units ?? [])
    : (previewUnits ?? []);
  const teamProfessionals: Profissional[] = isPublicBooking
    ? (publicTeam?.professionals ?? [])
    : (previewProfessionals ?? []);
  const teamEnabled = Boolean(
    planForTeam &&
      hasFeature(planForTeam, 'unidades_profissionais') &&
      teamUnits.length > 0 &&
      teamProfessionals.length > 0
  );
  const teamCandidates = teamEnabled
    ? bookingCandidates(teamUnits, teamProfessionals, {
        unitId: selectedUnitId || null,
        serviceId: mainService?.id ?? null,
      })
    : { unit: null as SalonUnit | null, professionals: [] as Profissional[] };
  // Profissionais ativas da unidade escolhida — opções do seletor. A
  // disponibilidade por serviço entra nas candidatas (teamCandidates);
  // se a cliente trocar para um serviço que a profissional escolhida não
  // faz, a escolha volta para "sem preferência" (efeito abaixo).
  const professionalOptions = teamEnabled
    ? teamProfessionals.filter(
        (professional) =>
          professional.active !== false &&
          (!professional.unitId ||
            !selectedUnitId ||
            professional.unitId === selectedUnitId)
      )
    : [];
  const stepOffset = teamEnabled ? 1 : 0;

  // Unidade padrão quando a equipe carrega (ou a escolha some da lista).
  useEffect(() => {
    if (!teamEnabled) return;
    const fallback = defaultUnit(teamUnits);
    const currentValid = teamUnits.some(
      (unit) => unit.id === selectedUnitId && unit.active !== false
    );
    if (!currentValid && fallback && fallback.id !== selectedUnitId) {
      setSelectedUnitId(fallback.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamEnabled, teamUnits, selectedUnitId]);

  // Profissional escolhida que não atende na unidade ou não faz o
  // serviço volta para "sem preferência".
  useEffect(() => {
    if (!selectedProfessionalId) return;
    const professional = teamProfessionals.find(
      (item) => item.id === selectedProfessionalId
    );
    const invalid =
      !professional ||
      (selectedUnitId &&
        professional.unitId &&
        professional.unitId !== selectedUnitId) ||
      (mainService && !professionalDoesService(professional, mainService.id));
    if (invalid) setSelectedProfessionalId('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProfessionalId, selectedUnitId, mainService?.id, teamProfessionals]);

  const busySlotsForDate = isPublicBooking
    ? publicBusySlots.map((slot) => ({
        time: slot.time,
        durationMinutes: slot.durationMinutes,
        status: 'agendado' as const,
      }))
    : appointments
        .filter((appointment) => appointment.date === date)
        .map((appointment) => ({
          time: appointment.time,
          durationMinutes: appointment.durationMinutes,
          status: appointment.status,
        }));
  // Ocupados COM a profissional de cada atendimento (trava por profissional).
  const busyWithProfessional: ProfessionalBusySlot[] = isPublicBooking
    ? publicBusySlots.map((slot) => ({
        date,
        time: slot.time,
        durationMinutes: slot.durationMinutes,
        status: 'agendado' as const,
        professionalId: slot.professionalId ?? null,
      }))
    : appointments
        .filter((appointment) => appointment.date === date)
        .map((appointment) => ({
          date: appointment.date,
          time: appointment.time,
          durationMinutes: appointment.durationMinutes,
          status: appointment.status,
          professionalId: appointment.professionalId ?? null,
        }));
  const slotsForProfessional = (professionalId: string) =>
    generateAvailableSlots({
      date,
      durationMinutes: totalDuration || mainService?.durationMinutes || 60,
      workingHours: effectiveWorkingHours,
      busy: busyWithProfessional
        .filter(
          (slot) => !slot.professionalId || slot.professionalId === professionalId
        )
        .map((slot) => ({
          time: slot.time,
          durationMinutes: slot.durationMinutes,
          status: slot.status,
        })),
    });
  const timeSlots = teamEnabled
    ? selectedProfessionalId
      ? slotsForProfessional(selectedProfessionalId)
      : [
          ...new Set(
            teamCandidates.professionals.flatMap((professional) =>
              slotsForProfessional(professional.id)
            )
          ),
        ].sort()
    : generateAvailableSlots({
        date,
        durationMinutes: totalDuration || mainService?.durationMinutes || 60,
        workingHours: effectiveWorkingHours,
        busy: busySlotsForDate,
      });
  const effectivePlan = isPublicBooking
    ? (publicPlan ?? salon?.plan)
    : (salon?.plan ?? publicPlan);
  const portalLockedByPlan = Boolean(
    effectivePlan && !hasFeature(effectivePlan, 'portal_cliente')
  );
  const selectedWeekday = weekdayKeyForDate(date);
  const isClosedOnSelectedDate = selectedWeekday
    ? !normalizeWorkingHours(effectiveWorkingHours).days[selectedWeekday].open
    : false;
  // Só mostra a grade de horários quando serviços, funcionamento, plano e
  // horários ocupados do dia já chegaram — senão a lista muda no meio da
  // primeira renderização (horários somem/aparecem).
  const publicDataReady =
    !isPublicBooking ||
    (publicServicesLoaded &&
      publicWorkingHoursLoaded &&
      publicPlanLoaded &&
      publicTeamLoaded &&
      publicBusyLoadedFor === date);

  // Mantém o horário escolhido dentro dos oferecidos (troca de dia/serviço
  // pode invalidar a escolha anterior).
  useEffect(() => {
    if (time && timeSlots.includes(time)) return;
    setTime(timeSlots[0] ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, timeSlots.join(',')]);

  // Check if slot is taken
  const isSlotBooked = (checkTime: string) => {
    const duration = totalDuration || mainService?.durationMinutes || 60;
    if (teamEnabled) {
      // Trava por profissional: o horário só está ocupado se TODAS as
      // profissionais candidatas estiverem ocupadas nele.
      if (selectedProfessionalId) {
        return isSlotBookedForProfessional(
          busyWithProfessional,
          date,
          checkTime,
          duration,
          selectedProfessionalId
        );
      }
      return !isSlotFreeForAnyProfessional(
        busyWithProfessional,
        date,
        checkTime,
        duration,
        teamCandidates.professionals.map((professional) => professional.id)
      );
    }
    if (isPublicBooking) {
      return isSlotBookedByOverlap(
        publicBusySlots.map((slot) => ({
          date,
          time: slot.time,
          durationMinutes: slot.durationMinutes,
          status: 'agendado' as const,
        })),
        date,
        checkTime,
        duration
      );
    }
    return isSlotBookedByOverlap(appointments, date, checkTime, duration);
  };

  const handleToggleExtra = (extraId: string) => {
    setSelectedExtraIds((prev) =>
      prev.includes(extraId) ? prev.filter((id) => id !== extraId) : [...prev, extraId]
    );
  };

  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setBookingError('');
    if (!clientName.trim() || !clientPhone.trim()) {
      setBookingError('Informe seu nome e WhatsApp para o estúdio confirmar o horário.');
      return;
    }
    if (!mainService) {
      setBookingError('Este estúdio ainda não cadastrou serviços para agendamento online. Fale pelo WhatsApp.');
      return;
    }
    if (portalLockedByPlan) {
      setBookingError('O agendamento online não está disponível neste estúdio no momento.');
      return;
    }
    if (!time || !timeSlots.includes(time)) {
      setBookingError(
        isClosedOnSelectedDate
          ? 'O estúdio não atende nesse dia. Escolha outro dia, por favor.'
          : 'Escolha um dos horários disponíveis para esse dia.'
      );
      return;
    }
    if (
      !isWithinWorkingHours(
        date,
        time,
        totalDuration || mainService.durationMinutes || 60,
        effectiveWorkingHours
      )
    ) {
      setBookingError('Esse horário está fora do funcionamento do estúdio. Escolha outro, por favor.');
      return;
    }
    if (isSlotBooked(time)) {
      setBookingError('Esse horário acabou de ser ocupado. Escolha outro horário, por favor.');
      return;
    }

    const allServiceNames = [mainService.name, ...selectedExtras.map((s) => s.name)];
    const allServiceIds = [mainService.id, ...selectedExtraIds];

    const newAppointment: Appointment = {
      id: newId(),
      unitId: teamEnabled
        ? teamCandidates.unit?.id ?? selectedUnitId ?? undefined
        : undefined,
      professionalId: teamEnabled
        ? selectedProfessionalId || undefined
        : undefined,
      clientId: newId(),
      clientName: clientName.trim(),
      clientPhone: clientPhone.trim(),
      serviceIds: allServiceIds,
      serviceNames: allServiceNames,
      date,
      time,
      durationMinutes: totalDuration,
      totalPrice,
      status: 'agendado',
      notes: [
        preferredShape ? `Formato de unha: ${preferredShape}` : '',
        notes.trim() ? `Obs: ${notes.trim()}` : '',
      ]
        .filter(Boolean)
        .join('. '),
      paymentMethod: 'pendente',
      paid: false,
    };

    if (isPublicBooking && salonSlug) {
      // Grava no banco com checagem de conflito. Só mostra a tela de
      // confirmação se o agendamento foi realmente registrado.
      setBookingSubmitting(true);
      try {
        const result = await publicBookAppointment({
          salonSlug,
          clientName: clientName.trim(),
          clientPhone: clientPhone.trim(),
          serviceIds: allServiceIds,
          date,
          time,
          notes: newAppointment.notes,
          // Equipe: unidade sempre vai quando a função está ativa (a RPC
          // resolve a profissional livre quando vem "sem preferência").
          unitId: teamEnabled ? selectedUnitId || null : undefined,
          professionalId: teamEnabled ? selectedProfessionalId || null : undefined,
        });
        if (result.error) {
          const message = result.error.toLowerCase();
          setBookingError(
            message.includes('ocupado') || message.includes('conflito')
              ? 'Esse horário acabou de ser ocupado por outra cliente. Escolha outro horário, por favor.'
              : 'Não foi possível registrar o agendamento online agora. Tente de novo ou confirme pelo WhatsApp do estúdio.'
          );
          const busy = await fetchPublicBusySlots(salonSlug, date);
          if (busy) setPublicBusySlots(busy);
          return;
        }
        setBookingSuccess({
          ...newAppointment,
          id: result.appointmentId ?? newAppointment.id,
          totalPrice: result.totalPrice ?? newAppointment.totalPrice,
          durationMinutes: result.durationMinutes ?? newAppointment.durationMinutes,
        });
      } finally {
        setBookingSubmitting(false);
      }
      return;
    }

    onBookAppointment(newAppointment, {
      name: clientName.trim(),
      phone: clientPhone.trim(),
      preferredNailShape: (preferredShape || 'amendoada') as Client['preferredNailShape'],
    });

    setBookingSuccess(newAppointment);
  };

  const handleSearchPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setMyError('');
    setMyMessage('');
    if (!isValidClientPhone(searchPhone)) {
      setFoundAppointments(null);
      setMyError('Digite seu WhatsApp completo, com DDD — o mesmo usado no agendamento.');
      return;
    }
    if (isPublicBooking && salonSlug) {
      // Link público: o banco confere o telefone exato e devolve só os
      // horários futuros desta cliente neste estúdio.
      setSearchingMine(true);
      try {
        const result = await fetchMyAppointments(salonSlug, searchPhone);
        if (result.error || !result.appointments) {
          setFoundAppointments(null);
          setMyError(
            'Não foi possível consultar seus horários agora. Tente de novo ou fale com o estúdio pelo WhatsApp.'
          );
          return;
        }
        setFoundAppointments(result.appointments);
      } finally {
        setSearchingMine(false);
      }
      return;
    }
    // Prévia interna (sem slug): mesma regra sobre a agenda da sessão.
    setFoundAppointments(
      futureAppointmentsForPhone(appointments, searchPhone).map((apt) => ({
        id: apt.id,
        serviceNames: apt.serviceNames,
        date: apt.date,
        time: apt.time,
        durationMinutes: apt.durationMinutes,
        totalPrice: apt.totalPrice,
        status: apt.status,
        canCancel: canCancelOnline(apt),
      }))
    );
  };

  const handleCancelMine = async (apt: MyAppointment) => {
    if (!window.confirm(
      `Cancelar seu horário de ${formatDateBR(apt.date)} às ${apt.time}? O horário volta a ficar livre para outra cliente.`
    )) return;
    setMyError('');
    setMyMessage('');
    if (isPublicBooking && salonSlug) {
      setCancelingId(apt.id);
      try {
        const result = await cancelMyAppointment(salonSlug, searchPhone, apt.id);
        if (result.error) {
          setMyError(result.error);
          return;
        }
      } finally {
        setCancelingId(null);
      }
    }
    setFoundAppointments((prev) => (prev ?? []).filter((item) => item.id !== apt.id));
    setMyMessage('Horário cancelado. Quando quiser, agende um novo horário por aqui.');
    // A grade do dia volta a mostrar o horário liberado.
    setPublicReloadNonce((n) => n + 1);
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-stone-800 flex flex-col font-sans">
      {/* Top Header */}
      <header className="bg-white border-b border-[#E3DFFD] shadow-xs sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 min-h-18 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              onClick={onBackToHome}
              className="p-2 rounded-xl text-stone-500 hover:text-stone-900 hover:bg-stone-100 transition-colors cursor-pointer"
              title="Voltar para a página inicial"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <BrandLogo size="sm" showText={false} src={studioLogoUrl} alt={studioName} className="shrink-0" />
            <div className="flex flex-col min-w-0">
              <span className="text-sm font-bold leading-tight text-stone-900 break-words">
                {studioName}
              </span>
              <span className="text-[10px] uppercase tracking-wider font-semibold text-[#7C3AED]">
                Portal da Cliente
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {onShareClientLink && (
              <button
                onClick={onShareClientLink}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#7C3AED] bg-[#F5F3FF] hover:bg-[#F5F3FF] border border-[#E3DFFD]/80 px-3 py-1.5 rounded-xl transition-all cursor-pointer shadow-xs active:scale-95"
                title="Compartilhar link deste portal com uma amiga"
              >
                <Share2 className="w-3.5 h-3.5 text-[#8B5CF6]" />
                <span className="hidden sm:inline">Compartilhar Link</span>
              </button>
            )}
            <button
              onClick={onGoToManicurePanel}
              className="whitespace-nowrap text-[11px] sm:text-xs font-semibold text-stone-500 hover:text-stone-800 px-2 sm:px-3 py-1.5 rounded-lg border border-stone-200 hover:border-stone-400 bg-white transition-colors cursor-pointer"
            >
              🔒 Área do Estúdio
            </button>
          </div>
        </div>
      </header>

      {/* Hero Banner inside Portal */}
      <div className="bg-gradient-to-r from-[#F5F3FF] to-[#FAF7F2] border-b border-[#E3DFFD]/60 py-6 px-4">
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1 text-[11px] font-bold text-[#7C3AED] uppercase tracking-wider bg-white px-2.5 py-0.5 rounded-full border border-[#E3DFFD]/60 mb-1">
              <Sparkles className="w-3 h-3 text-[#8B5CF6]" />
              <span>{studioName} • {area.label} • Espaço da Cliente</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-normal font-['Playfair_Display',serif] text-stone-900">
              {area.heroTitle}
            </h1>
            {(studioAddress || studioPhone) && (
              <p className="text-xs sm:text-sm text-stone-600 mt-1">
                {[studioAddress, studioPhone && `WhatsApp ${studioPhone}`]
                  .filter(Boolean)
                  .join(' • ')}
              </p>
            )}
          </div>

          {/* Navigation Pill Tabs */}
          <div className="flex bg-white p-1 rounded-2xl border border-stone-200 shadow-xs text-xs font-semibold">
            <button
              onClick={() => {
                setActiveTab('agendar');
                setBookingSuccess(null);
              }}
              className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer ${
                activeTab === 'agendar'
                  ? 'bg-[#8B5CF6] text-white shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Agendar Online
            </button>
            <button
              onClick={() => setActiveTab('meus-horarios')}
              className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer ${
                activeTab === 'meus-horarios'
                  ? 'bg-[#8B5CF6] text-white shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Meus Horários
            </button>
            <button
              onClick={() => setActiveTab('fidelidade')}
              className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer ${
                activeTab === 'fidelidade'
                  ? 'bg-[#8B5CF6] text-white shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Cartão Fidelidade
            </button>
            <button
              onClick={() => setActiveTab('cuidados')}
              className={`px-3.5 py-2 rounded-xl transition-all cursor-pointer ${
                activeTab === 'cuidados'
                  ? 'bg-[#8B5CF6] text-white shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Dicas & Cuidados
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-8">
        {/* TAB 1: AGENDAMENTO ONLINE */}
        {activeTab === 'agendar' && (
          <div>
            {portalLockedByPlan ? (
              salon && !isPublicBooking ? (
                <PlanLockedView
                  feature="portal_cliente"
                  currentPlan={effectivePlan}
                  studioName={studioName}
                />
              ) : (
                <div className="bg-white rounded-3xl p-8 border border-stone-200/80 shadow-xs text-center max-w-lg mx-auto space-y-3">
                  <h2 className="text-xl font-bold font-['Playfair_Display',serif] text-stone-900">
                    Agendamento online indisponível
                  </h2>
                  <p className="text-sm text-stone-600">
                    O {studioName} não está recebendo agendamentos online no momento.
                    {studioPhone
                      ? ' Fale com o estúdio pelo WhatsApp para marcar seu horário.'
                      : ''}
                  </p>
                  {studioPhone && (
                    <a
                      href={studioWhatsAppUrl(`Olá! Quero agendar um horário no ${studioName}.`)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-xl bg-[#8B5CF6] px-5 py-2.5 text-sm font-bold text-white shadow-xs transition-all hover:bg-[#7C3AED] active:scale-95"
                    >
                      Chamar no WhatsApp
                    </a>
                  )}
                </div>
              )
            ) : bookingSuccess ? (
              <div className="bg-white rounded-3xl p-8 border border-emerald-200 shadow-lg text-center max-w-lg mx-auto space-y-5 animate-in fade-in zoom-in-95">
                <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-10 h-10" />
                </div>

                <div className="space-y-1">
                  <h2 className="text-2xl font-bold font-['Playfair_Display',serif] text-stone-900">
                    Agendamento Solicitado!
                  </h2>
                  <p className="text-sm text-stone-600">
                    Obrigado, <strong>{bookingSuccess.clientName}</strong>! Seu horário foi registrado no sistema do {studioName}.
                  </p>
                </div>

                <div className="bg-[#FAF7F2] rounded-2xl p-4 text-xs text-stone-700 text-left space-y-2 border border-stone-200/60">
                  <div className="flex justify-between border-b border-stone-200/60 pb-1.5">
                    <span className="text-stone-500">Procedimento:</span>
                    <strong className="text-stone-900">{bookingSuccess.serviceNames.join(', ')}</strong>
                  </div>
                  <div className="flex justify-between border-b border-stone-200/60 pb-1.5">
                    <span className="text-stone-500">Data e Horário:</span>
                    <strong className="text-[#8B5CF6]">
                      {formatDateBR(bookingSuccess.date)} às {bookingSuccess.time}
                    </strong>
                  </div>
                  {teamEnabled && bookingSuccess.unitId && (
                    <div className="flex justify-between border-b border-stone-200/60 pb-1.5">
                      <span className="text-stone-500">Unidade:</span>
                      <strong className="text-stone-900">
                        {teamUnits.find((unit) => unit.id === bookingSuccess.unitId)?.name ??
                          'Unidade principal'}
                      </strong>
                    </div>
                  )}
                  {teamEnabled && (
                    <div className="flex justify-between border-b border-stone-200/60 pb-1.5">
                      <span className="text-stone-500">Profissional:</span>
                      <strong className="text-stone-900">
                        {bookingSuccess.professionalId
                          ? teamProfessionals.find(
                              (professional) =>
                                professional.id === bookingSuccess.professionalId
                            )?.name ?? 'A combinar com o estúdio'
                          : 'Primeira disponível'}
                      </strong>
                    </div>
                  )}
                  <div className="flex justify-between border-b border-stone-200/60 pb-1.5">
                    <span className="text-stone-500">Valor Estimado:</span>
                    <strong className="text-emerald-700 font-bold">{formatCurrency(bookingSuccess.totalPrice)}</strong>
                  </div>
                  {studioAddress && (
                    <div className="flex justify-between pt-1">
                      <span className="text-stone-500">Endereço:</span>
                      <span className="text-stone-800 text-right">{studioAddress}</span>
                    </div>
                  )}
                </div>

                <div className="space-y-3 pt-2">
                  {studioPhone && (
                    <a
                      href={studioWhatsAppUrl(
                        `Olá, ${studioName}! Acabei de agendar pelo site:\n\n✨ *Nome:* ${bookingSuccess.clientName}\n📅 *Data:* ${formatDateBR(bookingSuccess.date)} às ${bookingSuccess.time}\n💅 *Serviço:* ${bookingSuccess.serviceNames.join(', ')}\n💬 *Valor:* ${formatCurrency(bookingSuccess.totalPrice)}\n\nPoderia confirmar por gentileza? ❤️`
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors"
                    >
                      <Phone className="w-4 h-4" />
                      <span>Confirmar pelo WhatsApp</span>
                    </a>
                  )}

                  {/* Google Review Invite Link */}
                  <a
                    href={studioReviewsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 rounded-xl border border-stone-200 hover:bg-stone-50 text-stone-700 font-semibold text-xs flex items-center justify-center gap-2 transition-colors shadow-2xs"
                  >
                    <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.24v3.15C3.26 21.36 7.33 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.24C.45 8.16 0 9.97 0 12s.45 3.84 1.24 5.42l4.04-3.15z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.24 6.58l4.04 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                      />
                    </svg>
                    <span>Avaliar {studioName} no Google ⭐⭐⭐⭐⭐</span>
                  </a>

                  <button
                    onClick={() => {
                      setBookingSuccess(null);
                      setClientName('');
                      setClientPhone('');
                      setNotes('');
                    }}
                    className="text-xs text-stone-500 hover:text-stone-800 underline font-medium cursor-pointer"
                  >
                    Fazer outro agendamento
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitBooking} className="space-y-8">
                {/* Equipe: Unidade & Profissional (Premium+) */}
                {teamEnabled && (
                  <div className="bg-white rounded-3xl p-6 sm:p-8 border border-stone-200/80 shadow-xs">
                    <div className="flex items-center gap-2 mb-4">
                      <span className="w-6 h-6 rounded-full bg-[#F5F3FF] text-[#7C3AED] font-bold text-xs flex items-center justify-center">
                        1
                      </span>
                      <h2 className="text-lg font-bold font-['Playfair_Display',serif] text-stone-900">
                        Escolha a Unidade e a Profissional
                      </h2>
                    </div>

                    {teamUnits.filter((unit) => unit.active !== false).length > 1 && (
                      <div className="mb-5">
                        <label className="block text-xs font-semibold text-stone-700 mb-2">
                          Unidade:
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {teamUnits
                            .filter((unit) => unit.active !== false)
                            .map((unit) => (
                              <button
                                type="button"
                                key={unit.id}
                                onClick={() => {
                                  setSelectedUnitId(unit.id);
                                  setSelectedProfessionalId('');
                                }}
                                className={`text-left px-4 py-3 rounded-2xl border transition-all cursor-pointer ${
                                  selectedUnitId === unit.id
                                    ? 'border-[#8B5CF6] bg-[#F5F3FF] shadow-xs'
                                    : 'border-stone-200 bg-white hover:border-[#8B5CF6]'
                                }`}
                              >
                                <span className="block text-sm font-bold text-stone-900">
                                  {unit.name}
                                </span>
                                {unit.address && (
                                  <span className="block text-[11px] text-stone-500 mt-0.5">
                                    {unit.address}
                                  </span>
                                )}
                              </button>
                            ))}
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-2">
                        Profissional:
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedProfessionalId('')}
                          className={`px-3.5 py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                            selectedProfessionalId === ''
                              ? 'bg-[#8B5CF6] text-white border-[#8B5CF6] shadow-xs'
                              : 'bg-white text-stone-700 border-stone-200 hover:border-[#8B5CF6]'
                          }`}
                        >
                          Sem preferência (primeira disponível)
                        </button>
                        {professionalOptions.map((professional) => (
                          <button
                            type="button"
                            key={professional.id}
                            onClick={() => setSelectedProfessionalId(professional.id)}
                            className={`px-3.5 py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                              selectedProfessionalId === professional.id
                                ? 'bg-[#8B5CF6] text-white border-[#8B5CF6] shadow-xs'
                                : 'bg-white text-stone-700 border-stone-200 hover:border-[#8B5CF6]'
                            }`}
                          >
                            {professionalDisplayName(professional, teamUnits)}
                          </button>
                        ))}
                      </div>
                      {professionalOptions.length === 0 && (
                        <p className="text-[11px] text-stone-500 mt-2">
                          As profissionais desta unidade aparecem aqui assim que a agenda delas estiver aberta.
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* Escolha do Procedimento */}
                <div className="bg-white rounded-3xl p-6 sm:p-8 border border-stone-200/80 shadow-xs">
                  <div className="flex items-center gap-2 mb-4">
                    <span className="w-6 h-6 rounded-full bg-[#F5F3FF] text-[#7C3AED] font-bold text-xs flex items-center justify-center">
                      {1 + stepOffset}
                    </span>
                    <h2 className="text-lg font-bold font-['Playfair_Display',serif] text-stone-900">
                      Escolha o Procedimento Principal
                    </h2>
                  </div>

                  {mainServices.length === 0 && (
                    <div className="rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-4 text-sm text-stone-600">
                      {isPublicBooking && !publicServicesLoaded ? (
                        'Carregando os serviços do estúdio...'
                      ) : isPublicBooking && publicServicesError ? (
                        <>
                          <p>
                            Não foi possível carregar os serviços do estúdio agora. Confira
                            sua conexão e tente de novo.
                          </p>
                          <button
                            type="button"
                            onClick={() => setPublicReloadNonce((n) => n + 1)}
                            className="mt-2 font-bold text-[#7C3AED] underline underline-offset-2 cursor-pointer"
                          >
                            Tentar de novo
                          </button>
                        </>
                      ) : (
                        'Este estúdio ainda não cadastrou serviços para agendamento online. Fale pelo WhatsApp para marcar seu horário.'
                      )}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {mainServices.map((srv) => {
                        const isSelected = selectedServiceId === srv.id;
                        return (
                          <div
                            key={srv.id}
                            onClick={() => setSelectedServiceId(srv.id)}
                            className={`p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                              isSelected
                                ? 'border-[#8B5CF6] bg-[#F5F3FF]/60 ring-2 ring-[#8B5CF6]/20 shadow-xs'
                                : 'border-stone-200 hover:border-stone-300 bg-white'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <h3 className="text-sm font-bold text-stone-900">{srv.name}</h3>
                                <p className="text-xs text-stone-500 mt-0.5 line-clamp-2">{srv.description}</p>
                              </div>
                              <span className="text-base font-extrabold text-[#8B5CF6] shrink-0">
                                {formatCurrency(srv.price)}
                              </span>
                            </div>
                            <div className="mt-3 flex items-center justify-between text-[11px] text-stone-500 pt-2 border-t border-stone-100">
                              <span className="flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {srv.durationMinutes} min
                              </span>
                              <span className={`font-semibold ${isSelected ? 'text-[#8B5CF6]' : 'text-stone-400'}`}>
                                {isSelected ? 'Selecionado' : 'Selecionar'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                  </div>

                  {/* Adicionais opcionais (ex.: decoração de unha) */}
                  {extraServices.length > 0 && (
                  <div className="mt-6 pt-4 border-t border-stone-100">
                    <p className="text-xs font-bold text-stone-700 uppercase tracking-wider mb-3">
                      Adicionais Opcionais:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {extraServices.map((extra) => {
                          const isChecked = selectedExtraIds.includes(extra.id);
                          return (
                            <label
                              key={extra.id}
                              className={`flex items-center justify-between p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                                isChecked
                                  ? 'border-[#8B5CF6] bg-[#F5F3FF]/40 text-stone-900 font-semibold'
                                  : 'border-stone-200 text-stone-600 hover:bg-stone-50'
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => handleToggleExtra(extra.id)}
                                  className="rounded text-[#8B5CF6] focus:ring-[#8B5CF6]"
                                />
                                <span>{extra.name}</span>
                              </div>
                              <span className="font-bold text-[#8B5CF6]">+{formatCurrency(extra.price)}</span>
                            </label>
                          );
                        })}
                    </div>
                  </div>
                  )}
                </div>

                {/* Data e Horário */}
                <div className="bg-white rounded-3xl p-6 sm:p-8 border border-stone-200/80 shadow-xs">
                  <div className="flex items-center gap-2 mb-4">
                    <span className="w-6 h-6 rounded-full bg-[#F5F3FF] text-[#7C3AED] font-bold text-xs flex items-center justify-center">
                      {2 + stepOffset}
                    </span>
                    <h2 className="text-lg font-bold font-['Playfair_Display',serif] text-stone-900">
                      Selecione o Dia e o Horário
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-2">
                        Data do Atendimento:
                      </label>
                      <input
                        type="date"
                        value={date}
                        min={localDateString()}
                        onChange={(e) => setDate(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-xl border border-stone-200 text-sm focus:border-[#8B5CF6] focus:ring-1 focus:ring-[#8B5CF6] outline-hidden bg-white"
                        required
                      />
                      <p className="text-[11px] text-stone-400 mt-1">
                        {workingHoursSummary(effectiveWorkingHours)}
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-2">
                        Horários Disponíveis no Dia:
                      </label>
                      {!publicDataReady ? (
                        <p className="rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-4 text-sm text-stone-600">
                          Carregando os horários disponíveis...
                        </p>
                      ) : timeSlots.length === 0 ? (
                        <p className="rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-4 text-sm text-stone-600">
                          {isClosedOnSelectedDate
                            ? 'O estúdio não atende nesse dia. Escolha outro dia no calendário ao lado.'
                            : 'Não há horários livres nesse dia para esse serviço. Tente outro dia ou fale com o estúdio pelo WhatsApp.'}
                        </p>
                      ) : (
                        <div className="grid max-h-56 grid-cols-3 gap-2 overflow-y-auto pr-1">
                          {timeSlots.map((slot) => {
                            const isSelected = time === slot;
                            return (
                              <button
                                type="button"
                                key={slot}
                                onClick={() => setTime(slot)}
                                className={`py-2 px-2 text-xs font-semibold rounded-xl border transition-all cursor-pointer ${
                                  isSelected
                                    ? 'bg-[#8B5CF6] text-white border-[#8B5CF6] shadow-xs'
                                    : 'bg-white text-stone-700 border-stone-200 hover:border-[#8B5CF6]'
                                }`}
                              >
                                {slot}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Seus Dados */}
                <div className="bg-white rounded-3xl p-6 sm:p-8 border border-stone-200/80 shadow-xs space-y-4">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="w-6 h-6 rounded-full bg-[#F5F3FF] text-[#7C3AED] font-bold text-xs flex items-center justify-center">
                      {3 + stepOffset}
                    </span>
                    <h2 className="text-lg font-bold font-['Playfair_Display',serif] text-stone-900">
                      Seus Dados para Contato
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-1">
                        Seu Nome Completo *
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: Beatriz Silva"
                        value={clientName}
                        onChange={(e) => setClientName(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-xl border border-stone-200 text-sm focus:border-[#8B5CF6] focus:ring-1 focus:ring-[#8B5CF6] outline-hidden"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-1">
                        WhatsApp (com DDD) *
                      </label>
                      <input
                        type="tel"
                        placeholder="Ex: (11) 98765-4321"
                        value={clientPhone}
                        onChange={(e) => setClientPhone(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-xl border border-stone-200 text-sm focus:border-[#8B5CF6] focus:ring-1 focus:ring-[#8B5CF6] outline-hidden"
                        required
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                    {area.isNails && (
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-1">
                        Formato de unha:
                      </label>
                      <select
                        value={preferredShape}
                        onChange={(e) => setPreferredShape(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-xl border border-stone-200 text-sm focus:border-[#8B5CF6] focus:ring-1 focus:ring-[#8B5CF6] outline-hidden bg-white"
                      >
                        <option value="">Não se aplica / sem preferência</option>
                        <option value="amendoada">Amendoada (Almond) - Mais pedido</option>
                        <option value="quadrada">Quadrada clássica</option>
                        <option value="bailarina">Bailarina (Coffin)</option>
                        <option value="stiletto">Stiletto marcante</option>
                        <option value="oval">Oval delicada</option>
                        <option value="redonda">Redonda natural</option>
                      </select>
                    </div>
                    )}

                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-1">
                        Observações ou Alergias (Opcional):
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: alergia a algum produto, pele sensível, preferência de atendimento..."
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-xl border border-stone-200 text-sm focus:border-[#8B5CF6] focus:ring-1 focus:ring-[#8B5CF6] outline-hidden"
                      />
                    </div>
                  </div>
                </div>

                {/* Resumo Final e Botão de Agendar */}
                <div className="bg-[#F5F3FF] rounded-3xl p-6 border border-[#E3DFFD] flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div>
                    <span className="text-xs text-stone-500 block">Total Previsto:</span>
                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl sm:text-3xl font-extrabold text-stone-900">
                        {formatCurrency(totalPrice)}
                      </span>
                      <span className="text-xs text-stone-600">
                        (Duração estimada: ~{totalDuration} min)
                      </span>
                    </div>
                    <p className="text-[11px] text-stone-500 mt-0.5">
                      Pagamento realizado no estúdio via Pix, Cartão ou Dinheiro.
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={bookingSubmitting || mainServices.length === 0 || !publicDataReady}
                    className="w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-gradient-to-r from-[#8B5CF6] to-[#7C3AED] hover:from-[#7C3AED] hover:to-[#6D28D9] text-white font-bold text-sm shadow-md transition-all active:scale-98 cursor-pointer disabled:opacity-50"
                  >
                    {bookingSubmitting ? 'Registrando...' : 'Confirmar Agendamento'}
                  </button>
                </div>
                {bookingError && (
                  <p role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-medium text-amber-900">
                    {bookingError}
                    {studioPhone && (
                      <>
                        {' '}
                        <a
                          href={studioWhatsAppUrl('Olá! Tentei agendar pelo site e não consegui. Pode me ajudar?')}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-bold underline underline-offset-2"
                        >
                          Falar com o estúdio no WhatsApp
                        </a>
                      </>
                    )}
                  </p>
                )}
              </form>
            )}
          </div>
        )}

        {/* TAB 2: MEUS HORÁRIOS */}
        {activeTab === 'meus-horarios' && (
          <div className="space-y-6">
            <div className="bg-white rounded-3xl p-6 sm:p-8 border border-stone-200 shadow-xs">
              <h2 className="text-xl font-bold font-['Playfair_Display',serif] text-stone-900 mb-2">
                Meus Horários
              </h2>
              <p className="text-xs text-stone-600 mb-1">
                Digite o WhatsApp completo (com DDD) usado no agendamento para ver seus
                próximos horários neste estúdio.
              </p>
              <p className="text-xs font-semibold text-[#7C3AED] mb-4">{CANCEL_RULE_TEXT}</p>

              <form onSubmit={handleSearchPhone} className="flex gap-2 max-w-md">
                <input
                  type="tel"
                  placeholder="Ex: (11) 98765-4321"
                  value={searchPhone}
                  onChange={(e) => setSearchPhone(e.target.value)}
                  className="flex-1 px-4 py-2.5 rounded-xl border border-stone-200 text-sm focus:border-[#8B5CF6] outline-hidden"
                  required
                />
                <button
                  type="submit"
                  disabled={searchingMine}
                  className="px-5 py-2.5 rounded-xl bg-[#8B5CF6] text-white font-semibold text-xs flex items-center gap-1.5 hover:bg-[#7C3AED] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>{searchingMine ? 'Buscando...' : 'Buscar'}</span>
                </button>
              </form>
              {myError && (
                <p role="alert" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">
                  {myError}
                </p>
              )}
              {myMessage && (
                <p className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-900">
                  {myMessage}
                </p>
              )}
            </div>

            {foundAppointments !== null && (
              <div className="space-y-4">
                {foundAppointments.length === 0 ? (
                  <div className="bg-white rounded-3xl p-8 text-center border border-stone-200 text-stone-500 text-sm">
                    Nenhum horário futuro encontrado para este WhatsApp neste estúdio.
                    Confira se digitou o número completo, com DDD, ou agende um horário novo
                    na aba Agendar Online.
                  </div>
                ) : (
                  foundAppointments.map((apt) => (
                    <div
                      key={apt.id}
                      className="bg-white rounded-2xl p-5 border border-stone-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] uppercase tracking-wider font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                            {apt.status === 'confirmado' ? 'Confirmado' : 'Agendado'}
                          </span>
                          <span className="text-xs font-bold text-[#8B5CF6]">
                            {formatDateBR(apt.date)} às {apt.time}
                          </span>
                        </div>
                        <h3 className="font-bold text-stone-900 text-sm">
                          {apt.serviceNames.join(', ') || 'Atendimento'}
                        </h3>
                        <p className="text-xs text-stone-500 mt-0.5">
                          Valor: {formatCurrency(apt.totalPrice)} • {apt.durationMinutes} min
                          {studioAddress ? ` • ${studioAddress}` : ''}
                        </p>
                        {!apt.canCancel && (
                          <p className="text-[11px] font-medium text-amber-700 mt-1">
                            Faltam menos de 2 horas: para desmarcar, fale com o estúdio pelo
                            WhatsApp.
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col gap-2 shrink-0">
                        {apt.canCancel && (
                          <button
                            type="button"
                            disabled={cancelingId === apt.id}
                            onClick={() => void handleCancelMine(apt)}
                            className="px-4 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {cancelingId === apt.id ? 'Cancelando...' : 'Cancelar horário'}
                          </button>
                        )}
                        {studioPhone && (
                          <a
                            href={studioWhatsAppUrl(
                              `Olá, ${studioName}, sobre o meu agendamento do dia ${formatDateBR(apt.date)} às ${apt.time}...`
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <Phone className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Falar no WhatsApp</span>
                          </a>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: CARTÃO FIDELIDADE */}
        {activeTab === 'fidelidade' && (
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#E3DFFD] shadow-xs space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs uppercase font-bold text-[#7C3AED] tracking-wider">
                  Programa Fidelidade VIP
                </span>
                <h2 className="text-2xl font-bold font-['Playfair_Display',serif] text-stone-900 mt-1">
                  Cartão Fidelidade {studioName}
                </h2>
                <p className="text-xs text-stone-500">
                  A cada atendimento concluído, você ganha 1 carimbo. No 10º atendimento, ganhe {area.loyaltyPrize}!
                </p>
              </div>
              <div className="w-12 h-12 rounded-2xl bg-[#F5F3FF] text-[#8B5CF6] flex items-center justify-center shrink-0">
                <Gift className="w-6 h-6" />
              </div>
            </div>

            {/* Cartela de 10 carimbos */}
            <div className="grid grid-cols-5 gap-3 sm:gap-4 py-4">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => {
                const isStamped = num <= 3; // Exemplo interativo com 3 carimbos
                return (
                  <div
                    key={num}
                    className={`aspect-square rounded-2xl border-2 flex flex-col items-center justify-center p-2 text-center transition-all ${
                      num === 10
                        ? 'border-amber-400 bg-amber-50/50 text-amber-700'
                        : isStamped
                        ? 'border-[#8B5CF6] bg-[#F5F3FF] text-[#8B5CF6]'
                        : 'border-dashed border-stone-200 text-stone-300'
                    }`}
                  >
                    {isStamped ? (
                      <Heart className="w-5 h-5 fill-current" />
                    ) : num === 10 ? (
                      <Gift className="w-5 h-5 text-amber-600" />
                    ) : (
                      <span className="text-xs font-bold text-stone-300">{num}</span>
                    )}
                    <span className="text-[10px] font-bold mt-1">
                      {num === 10 ? 'Prêmio!' : `#${num}`}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="bg-[#FAF7F2] rounded-2xl p-4 text-xs text-stone-600 border border-stone-200/60 flex items-start gap-2.5">
              <Info className="w-4 h-4 text-[#8B5CF6] shrink-0 mt-0.5" />
              <span>
                Seus carimbos são contabilizados automaticamente pelo {studioName} sempre que seu atendimento for marcado como concluído no sistema.
              </span>
            </div>
          </div>
        )}

        {/* TAB 4: GUIA DE CUIDADOS */}
        {activeTab === 'cuidados' && (
          <div className="space-y-4">
            <div className="bg-white rounded-3xl p-6 sm:p-8 border border-stone-200 shadow-xs">
              <h2 className="text-2xl font-bold font-['Playfair_Display',serif] text-stone-900 mb-1">
                {area.careTitle}
              </h2>
              <p className="text-xs text-stone-500 mb-6">{area.careIntro}</p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-stone-700">
                {area.careTips.map((tip, index) => (
                  <div key={tip.title} className="p-4 rounded-2xl bg-[#FAF7F2] border border-stone-200/60 space-y-1.5">
                    <strong className="block text-stone-900 font-bold text-sm">
                      {index + 1}. {tip.title}
                    </strong>
                    <p>{tip.text}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Google Review Invite Banner */}
            <div className="bg-gradient-to-r from-white to-[#F5F3FF]/50 rounded-3xl p-6 border border-stone-200/80 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-white shadow-xs border border-stone-200/80 flex items-center justify-center shrink-0">
                  <svg className="w-6 h-6" viewBox="0 0 24 24">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.24v3.15C3.26 21.36 7.33 24 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.24C.45 8.16 0 9.97 0 12s.45 3.84 1.24 5.42l4.04-3.15z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.24 6.58l4.04 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                    />
                  </svg>
                </div>
                <div>
                  <h3 className="font-bold text-stone-900 text-sm">
                    Já foi atendida no {studioName}?
                  </h3>
                  <p className="text-xs text-stone-500">
                    Sua opinião no Google nos ajuda muito e apoia nosso trabalho! ⭐⭐⭐⭐⭐
                  </p>
                </div>
              </div>

              <a
                href={studioReviewsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#7C3AED] text-white text-xs font-bold shadow-xs hover:shadow-md transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <span>Deixar Avaliação no Google</span>
                <ChevronRight className="w-4 h-4" />
              </a>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
