import { describe, expect, it, vi } from 'vitest'

import { displayName, firstName, formatDate, formatDateTime, initials, parseUtcDateTime, todayIso } from './format'

describe('formatDate', () => {
  it('formata no padrão do protótipo', () => {
    expect(formatDate('2023-03-12')).toBe('12 mar 2023')
    expect(formatDate('2024-12-01')).toBe('01 dez 2024')
  })

  it('não volta um dia por causa do fuso horário (bug comum com new Date)', () => {
    expect(formatDate('2025-01-01')).toBe('01 jan 2025')
  })

  it('mostra travessão quando não há data', () => {
    expect(formatDate(null)).toBe('—')
    expect(formatDate('')).toBe('—')
  })
})

describe('formatDateTime', () => {
  it('converte UTC sem fuso para o horário de Brasília no padrão do protótipo', () => {
    expect(formatDateTime('2026-12-01T14:03:22')).toBe('01 dez 2026, 11:03')
  })

  it('aceita microssegundos e o sufixo Z', () => {
    expect(formatDateTime('2026-12-01T14:03:22.123456')).toBe('01 dez 2026, 11:03')
    expect(formatDateTime('2026-12-01T14:03:22.123Z')).toBe('01 dez 2026, 11:03')
    expect(formatDateTime('2026-12-01T14:03Z')).toBe('01 dez 2026, 11:03')
  })

  it('volta o dia quando a hora UTC é de madrugada', () => {
    expect(formatDateTime('2026-12-01T01:30:00')).toBe('30 nov 2026, 22:30')
    expect(formatDateTime('2027-01-01T02:59:00')).toBe('31 dez 2026, 23:59')
  })

  it('mostra meia-noite como 00:xx', () => {
    expect(formatDateTime('2026-12-01T03:05:00')).toBe('01 dez 2026, 00:05')
  })

  it('mostra travessão quando não há data ou ela é inválida', () => {
    expect(formatDateTime(null)).toBe('—')
    expect(formatDateTime(undefined)).toBe('—')
    expect(formatDateTime('')).toBe('—')
    expect(formatDateTime('ontem')).toBe('—')
    expect(formatDateTime('2026-12-01')).toBe('—')
    expect(formatDateTime('2026-13-01T10:00:00')).toBe('—')
    expect(formatDateTime('2026-02-31T10:00:00')).toBe('—')
    expect(formatDateTime('2026-12-01T10:00:00-03:00')).toBe('—')
    expect(formatDateTime(1764597600000)).toBe('—')
  })
})

describe('parseUtcDateTime', () => {
  it('lê a string como UTC, sem depender do fuso da máquina', () => {
    expect(parseUtcDateTime('2026-12-01T14:03:22.999999')?.toISOString()).toBe('2026-12-01T14:03:22.000Z')
  })

  it('devolve null para valor inválido', () => {
    expect(parseUtcDateTime('2026-12-01T25:00:00')).toBeNull()
    expect(parseUtcDateTime(null)).toBeNull()
  })
})

describe('todayIso', () => {
  it('usa a data local no formato AAAA-MM-DD', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 9, 5, 23, 30)) // 5 out 2026, 23h30 local
    expect(todayIso()).toBe('2026-10-05')
    vi.useRealTimers()
  })
})

describe('nomes a partir do e-mail', () => {
  it('deriva o nome quando o e-mail tem separador', () => {
    expect(displayName('fernanda.costa@instituicao.edu.br')).toBe('Fernanda Costa')
    expect(displayName('joao_pedro-silva@x.br')).toBe('Joao Pedro Silva')
  })

  it('mostra o próprio e-mail quando não dá para deduzir um nome', () => {
    expect(displayName('nit@instituicao.edu.br')).toBe('nit@instituicao.edu.br')
  })

  it('gera iniciais para o avatar', () => {
    expect(initials('Fernanda Costa')).toBe('FC')
    expect(initials('nit@instituicao.edu.br')).toBe('NI')
    expect(initials('')).toBe('?')
  })

  it('extrai o primeiro nome para a saudação', () => {
    expect(firstName('fernanda.costa@instituicao.edu.br')).toBe('Fernanda')
    expect(firstName('nit@instituicao.edu.br')).toBe('')
  })
})
