import React, { useState } from 'react';
import { newId } from '../lib/ids';
import {
  Building2,
  Users,
  Plus,
  Edit2,
  Trash2,
  X,
  MapPin,
  Sparkles,
} from 'lucide-react';
import type { Profissional, SalonUnit, ServiceItem } from '../types';


interface TeamViewProps {
  units: SalonUnit[];
  professionals: Profissional[];
  services: ServiceItem[];
  readOnly?: boolean;
  onSaveUnit: (unit: SalonUnit) => void;
  onDeleteUnit: (id: string) => void;
  onToggleUnitActive: (id: string) => void;
  onSaveProfessional: (professional: Profissional) => void;
  onDeleteProfessional: (id: string) => void;
  onToggleProfessionalActive: (id: string) => void;
}

/**
 * Unidades & Profissionais (Premium/Personalizado): a dona cadastra as
 * unidades do negócio e a equipe de cada uma, com os serviços que cada
 * profissional realiza. A cliente escolhe unidade e profissional pelo
 * link; aqui a dona enxerga e organiza tudo.
 */
export const TeamView: React.FC<TeamViewProps> = ({
  units,
  professionals,
  services,
  readOnly = false,
  onSaveUnit,
  onDeleteUnit,
  onToggleUnitActive,
  onSaveProfessional,
  onDeleteProfessional,
  onToggleProfessionalActive,
}) => {
  const [unitFilter, setUnitFilter] = useState<string>('todas');

  // Modal de unidade
  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [unitToEdit, setUnitToEdit] = useState<SalonUnit | null>(null);
  const [unitName, setUnitName] = useState('');
  const [unitAddress, setUnitAddress] = useState('');

  // Modal de profissional
  const [professionalModalOpen, setProfessionalModalOpen] = useState(false);
  const [professionalToEdit, setProfessionalToEdit] = useState<Profissional | null>(null);
  const [profName, setProfName] = useState('');
  const [profUnitId, setProfUnitId] = useState('');
  const [profPhone, setProfPhone] = useState('');
  const [profPhotoUrl, setProfPhotoUrl] = useState('');
  const [profServiceIds, setProfServiceIds] = useState<string[]>([]);

  const visibleProfessionals =
    unitFilter === 'todas'
      ? professionals
      : professionals.filter((professional) => professional.unitId === unitFilter);

  const openNewUnit = () => {
    setUnitToEdit(null);
    setUnitName('');
    setUnitAddress('');
    setUnitModalOpen(true);
  };

  const openEditUnit = (unit: SalonUnit) => {
    setUnitToEdit(unit);
    setUnitName(unit.name);
    setUnitAddress(unit.address ?? '');
    setUnitModalOpen(true);
  };

  const handleSubmitUnit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!unitName.trim()) return;
    onSaveUnit({
      id: unitToEdit ? unitToEdit.id : newId(),
      name: unitName.trim(),
      address: unitAddress.trim() || undefined,
      active: unitToEdit ? unitToEdit.active : true,
      isDefault: unitToEdit?.isDefault,
    });
    setUnitModalOpen(false);
  };

  const openNewProfessional = () => {
    setProfessionalToEdit(null);
    setProfName('');
    setProfUnitId(
      unitFilter !== 'todas' ? unitFilter : (units.find((u) => u.isDefault)?.id ?? units[0]?.id ?? '')
    );
    setProfPhone('');
    setProfPhotoUrl('');
    setProfServiceIds([]);
    setProfessionalModalOpen(true);
  };

  const openEditProfessional = (professional: Profissional) => {
    setProfessionalToEdit(professional);
    setProfName(professional.name);
    setProfUnitId(professional.unitId ?? units[0]?.id ?? '');
    setProfPhone(professional.phone ?? '');
    setProfPhotoUrl(professional.photoUrl ?? '');
    setProfServiceIds(professional.serviceIds ?? []);
    setProfessionalModalOpen(true);
  };

  const toggleProfService = (serviceId: string) => {
    setProfServiceIds((prev) =>
      prev.includes(serviceId)
        ? prev.filter((id) => id !== serviceId)
        : [...prev, serviceId]
    );
  };

  const handleSubmitProfessional = (e: React.FormEvent) => {
    e.preventDefault();
    if (!profName.trim()) return;
    onSaveProfessional({
      id: professionalToEdit ? professionalToEdit.id : newId(),
      salonId: professionalToEdit?.salonId ?? '',
      unitId: profUnitId || undefined,
      name: profName.trim(),
      phone: profPhone.trim() || undefined,
      photoUrl: profPhotoUrl.trim() || undefined,
      serviceIds: profServiceIds,
      active: professionalToEdit ? (professionalToEdit.active ?? true) : true,
      isDefault: professionalToEdit?.isDefault,
    });
    setProfessionalModalOpen(false);
  };

  const servicesLabel = (professional: Profissional) => {
    const ids = professional.serviceIds ?? [];
    if (ids.length === 0) return 'Atende todos os serviços';
    const names = services
      .filter((service) => ids.includes(service.id))
      .map((service) => service.name);
    return names.length > 0 ? names.join(', ') : 'Atende todos os serviços';
  };

  const inputClass =
    'w-full bg-stone-50 border border-stone-300 rounded-lg px-3 py-2 text-sm text-stone-900 focus:ring-2 focus:ring-[#C4B5FD] focus:outline-hidden';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl p-5 border border-stone-200/80 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#7C3AED] bg-[#F5F3FF] px-2.5 py-0.5 rounded-md border border-[#E3DFFD]">
                Unidades &amp; Profissionais
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold font-['Playfair_Display',serif] text-stone-900 mt-1">
              Suas unidades e sua equipe
            </h1>
            <p className="text-xs text-stone-500 max-w-xl">
              Cadastre cada unidade do seu negócio e as profissionais de cada uma, com os
              serviços que cada uma faz. Pelo seu link, a cliente escolhe a unidade e a
              profissional — e cada profissional tem a própria agenda.
            </p>
          </div>

          {!readOnly && (
            <div className="flex flex-wrap gap-2 self-start sm:self-auto">
              <button
                onClick={openNewUnit}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#C4B5FD] text-[#7C3AED] hover:bg-[#F5F3FF] text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
              >
                <Building2 className="w-4 h-4" />
                <span>Nova Unidade</span>
              </button>
              <button
                onClick={openNewProfessional}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#8B5CF6] hover:bg-[#6D28D9] text-white text-xs sm:text-sm font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Nova Profissional</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Unidades */}
      <div>
        <h2 className="text-sm font-bold text-stone-800 mb-3 flex items-center gap-2">
          <Building2 className="w-4 h-4 text-[#8B5CF6]" />
          Unidades ({units.length})
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {units.map((unit) => {
            const teamCount = professionals.filter((p) => p.unitId === unit.id).length;
            return (
              <div
                key={unit.id}
                className={`bg-white rounded-2xl p-5 border transition-all ${
                  unit.active
                    ? 'border-stone-200/80 shadow-2xs'
                    : 'border-stone-200 opacity-60 bg-stone-50/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-1.5">
                    {unit.isDefault && (
                      <span className="text-[10px] font-bold text-[#7C3AED] bg-[#F5F3FF] border border-[#E3DFFD] px-2 py-0.5 rounded-full">
                        Principal
                      </span>
                    )}
                  </div>
                  {!readOnly && (
                    <button
                      onClick={() => onToggleUnitActive(unit.id)}
                      title={unit.active ? 'Desativar unidade' : 'Ativar unidade'}
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
                        unit.active
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-stone-200 text-stone-600 border-stone-300'
                      }`}
                    >
                      {unit.active ? 'Ativa' : 'Inativa'}
                    </button>
                  )}
                </div>
                <h3 className="text-base font-bold text-stone-900 leading-snug">{unit.name}</h3>
                {unit.address && (
                  <p className="flex items-center gap-1.5 text-xs text-stone-500 mt-1.5">
                    <MapPin className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                    <span>{unit.address}</span>
                  </p>
                )}
                <p className="text-xs text-stone-500 mt-1.5">
                  {teamCount} profissional{teamCount !== 1 ? 'is' : ''} nesta unidade
                </p>
                {!readOnly && (
                  <div className="flex items-center justify-end gap-1.5 mt-4 pt-3 border-t border-stone-100">
                    <button
                      onClick={() => openEditUnit(unit)}
                      className="p-1.5 rounded-lg border border-stone-200 hover:bg-stone-50 text-stone-600 transition-colors cursor-pointer flex items-center gap-1 text-xs font-semibold px-2.5"
                    >
                      <Edit2 className="w-3 h-3" />
                      <span>Editar</span>
                    </button>
                    {!unit.isDefault && (
                      <button
                        onClick={() => onDeleteUnit(unit.id)}
                        title="Excluir unidade"
                        className="p-1.5 rounded-lg border border-stone-200 hover:bg-[#F5F3FF] text-stone-400 hover:text-purple-600 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {units.length === 0 && (
          <div className="bg-white rounded-2xl border border-dashed border-stone-300 p-8 text-center">
            <p className="text-sm font-bold text-stone-800">Nenhuma unidade cadastrada</p>
            <p className="mt-1 text-xs text-stone-500">
              Toque em "Nova Unidade" para cadastrar o primeiro endereço do seu negócio.
            </p>
          </div>
        )}
      </div>

      {/* Profissionais */}
      <div>
        <h2 className="text-sm font-bold text-stone-800 mb-3 flex items-center gap-2">
          <Users className="w-4 h-4 text-[#8B5CF6]" />
          Profissionais ({professionals.length})
        </h2>

        {units.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-3">
            <button
              onClick={() => setUnitFilter('todas')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                unitFilter === 'todas'
                  ? 'bg-stone-900 text-white shadow-2xs font-semibold'
                  : 'bg-white border border-stone-200 text-stone-600 hover:bg-stone-50'
              }`}
            >
              Todas as unidades
            </button>
            {units.map((unit) => (
              <button
                key={unit.id}
                onClick={() => setUnitFilter(unit.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  unitFilter === unit.id
                    ? 'bg-stone-900 text-white shadow-2xs font-semibold'
                    : 'bg-white border border-stone-200 text-stone-600 hover:bg-stone-50'
                }`}
              >
                {unit.name}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleProfessionals.map((professional) => {
            const unit = units.find((u) => u.id === professional.unitId);
            const isActive = professional.active ?? true;
            return (
              <div
                key={professional.id}
                className={`bg-white rounded-2xl p-5 border transition-all ${
                  isActive
                    ? 'border-stone-200/80 shadow-2xs'
                    : 'border-stone-200 opacity-60 bg-stone-50/50'
                }`}
              >
                <div className="flex items-start gap-3">
                  {professional.photoUrl ? (
                    <img
                      src={professional.photoUrl}
                      alt={professional.name}
                      className="w-12 h-12 rounded-full object-cover border border-stone-200 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-[#F5F3FF] border border-[#E3DFFD] text-[#7C3AED] flex items-center justify-center font-bold text-sm shrink-0">
                      {professional.name
                        .split(' ')
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((part) => part[0]?.toUpperCase())
                        .join('')}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center flex-wrap gap-1.5">
                      <h3 className="text-sm font-bold text-stone-900 leading-snug">
                        {professional.name}
                      </h3>
                      {professional.isDefault && (
                        <span className="text-[10px] font-bold text-[#7C3AED] bg-[#F5F3FF] border border-[#E3DFFD] px-2 py-0.5 rounded-full">
                          Você (dona)
                        </span>
                      )}
                    </div>
                    {unit && (
                      <p className="text-[11px] text-stone-500 mt-0.5">
                        Unidade {unit.name}
                      </p>
                    )}
                    <p className="text-[11px] text-stone-500 mt-0.5 flex items-start gap-1">
                      <Sparkles className="w-3 h-3 text-stone-400 shrink-0 mt-px" />
                      <span>{servicesLabel(professional)}</span>
                    </p>
                  </div>
                </div>
                {!readOnly && (
                  <div className="flex items-center justify-between gap-1.5 mt-4 pt-3 border-t border-stone-100">
                    <button
                      onClick={() => onToggleProfessionalActive(professional.id)}
                      title={isActive ? 'Desativar profissional' : 'Ativar profissional'}
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-stone-200 text-stone-600 border-stone-300'
                      }`}
                    >
                      {isActive ? 'Ativa' : 'Inativa'}
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => openEditProfessional(professional)}
                        className="p-1.5 rounded-lg border border-stone-200 hover:bg-stone-50 text-stone-600 transition-colors cursor-pointer flex items-center gap-1 text-xs font-semibold px-2.5"
                      >
                        <Edit2 className="w-3 h-3" />
                        <span>Editar</span>
                      </button>
                      {!professional.isDefault && (
                        <button
                          onClick={() => onDeleteProfessional(professional.id)}
                          title="Excluir profissional"
                          className="p-1.5 rounded-lg border border-stone-200 hover:bg-[#F5F3FF] text-stone-400 hover:text-purple-600 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {visibleProfessionals.length === 0 && (
          <div className="bg-white rounded-2xl border border-dashed border-stone-300 p-8 text-center">
            <p className="text-sm font-bold text-stone-800">Nenhuma profissional aqui ainda</p>
            <p className="mt-1 text-xs text-stone-500">
              Toque em "Nova Profissional" e cadastre quem atende nesta unidade, com os
              serviços que ela faz.
            </p>
          </div>
        )}
      </div>

      {/* Modal: Unidade */}
      {unitModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-stone-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-xl border border-stone-200 overflow-hidden my-6 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between px-6 py-4 border-b border-stone-100 bg-[#F5F3FF]/60">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#8B5CF6] text-white flex items-center justify-center">
                  <Building2 className="w-4 h-4" />
                </div>
                <h2 className="text-base font-bold text-stone-900">
                  {unitToEdit ? 'Editar Unidade' : 'Nova Unidade'}
                </h2>
              </div>
              <button
                onClick={() => setUnitModalOpen(false)}
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitUnit} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Nome da unidade *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Penha, Carrão, Centro..."
                  value={unitName}
                  onChange={(e) => setUnitName(e.target.value)}
                  className={inputClass}
                />
                <p className="mt-1 text-[10px] text-stone-400">
                  É o nome que a cliente vê ao escolher onde quer ser atendida.
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Endereço (opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Rua das Flores, 123 - Penha"
                  value={unitAddress}
                  onChange={(e) => setUnitAddress(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setUnitModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-stone-300 text-stone-700 hover:bg-stone-50 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-bold transition-all shadow-sm shadow-[#8b5cf6]/30 cursor-pointer"
                >
                  Salvar Unidade
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Profissional */}
      {professionalModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-stone-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-xl border border-stone-200 overflow-hidden my-6 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between px-6 py-4 border-b border-stone-100 bg-[#F5F3FF]/60">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#8B5CF6] text-white flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </div>
                <h2 className="text-base font-bold text-stone-900">
                  {professionalToEdit ? 'Editar Profissional' : 'Nova Profissional'}
                </h2>
              </div>
              <button
                onClick={() => setProfessionalModalOpen(false)}
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={handleSubmitProfessional}
              className="p-6 space-y-4 max-h-[80vh] overflow-y-auto"
            >
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Nome da profissional *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Ana, Juliana..."
                  value={profName}
                  onChange={(e) => setProfName(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Unidade *
                  </label>
                  <select
                    value={profUnitId}
                    onChange={(e) => setProfUnitId(e.target.value)}
                    className={inputClass}
                    required
                  >
                    {units.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {unit.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    WhatsApp (opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="(11) 99999-9999"
                    value={profPhone}
                    onChange={(e) => setProfPhone(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Foto — link da imagem (opcional)
                </label>
                <input
                  type="url"
                  placeholder="https://..."
                  value={profPhotoUrl}
                  onChange={(e) => setProfPhotoUrl(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Serviços que ela realiza
                </label>
                <p className="text-[11px] text-stone-500 mb-2">
                  Sem marcar nenhum, ela atende todos os serviços. Marque só os que ela
                  faz se quiser limitar.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto p-1 border border-stone-200 rounded-xl bg-stone-50/50">
                  {services
                    .filter((service) => service.active)
                    .map((service) => {
                      const checked = profServiceIds.includes(service.id);
                      return (
                        <label
                          key={service.id}
                          className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition-all ${
                            checked
                              ? 'border-[#8B5CF6] bg-[#F5F3FF]/40 text-stone-900 font-semibold'
                              : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleProfService(service.id)}
                            className="rounded text-[#8B5CF6] focus:ring-[#8B5CF6]"
                          />
                          <span>{service.name}</span>
                        </label>
                      );
                    })}
                  {services.filter((service) => service.active).length === 0 && (
                    <p className="text-xs text-stone-500 p-2">
                      Cadastre os serviços na aba Serviços &amp; Preços primeiro.
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setProfessionalModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-stone-300 text-stone-700 hover:bg-stone-50 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-bold transition-all shadow-sm shadow-[#8b5cf6]/30 cursor-pointer"
                >
                  Salvar Profissional
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
