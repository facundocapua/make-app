// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { savePaymentAction } from './actions'
import PaymentForm from '.'

vi.mock('./actions', () => ({ savePaymentAction: vi.fn() }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

// The labels aren't tied to their fields, so the fields are found by placeholder
const amountInput = () => screen.getByPlaceholderText('Monto') as HTMLInputElement
const descriptionInput = () => screen.getByPlaceholderText('Description') as HTMLInputElement
const saveButton = () => screen.getByRole('button', { name: 'Guardar' })

const fillForm = () => {
  fireEvent.change(descriptionInput(), { target: { value: 'Novia' } })
  fireEvent.change(amountInput(), { target: { value: '15000' } })
  fireEvent.change(document.getElementById('service')!, { target: { value: 'Curso' } })
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(cleanup)

describe('PaymentForm', () => {
  it('asks for an amount above zero before saving', () => {
    render(<PaymentForm />)

    fireEvent.click(saveButton())

    expect(toast.error).toHaveBeenCalledWith('Ingresá un monto mayor a cero', expect.anything())
    expect(savePaymentAction).not.toHaveBeenCalled()
  })

  it('saves the payment and clears the form', async () => {
    vi.mocked(savePaymentAction).mockResolvedValue({ ok: true })
    render(<PaymentForm />)
    fillForm()

    fireEvent.click(saveButton())

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Pago guardado con éxito', expect.anything()))
    expect(savePaymentAction).toHaveBeenCalledWith(expect.objectContaining({
      description: 'Novia',
      amount: 15000,
      service: 'Curso',
      paymentMethod: 'Efectivo'
    }))
    expect(amountInput().value).toBe('0')
    expect(descriptionInput().value).toBe('')
  })

  it('shows the error the action returns and keeps the form', async () => {
    vi.mocked(savePaymentAction).mockResolvedValue({ ok: false, error: 'El pago no es válido' })
    render(<PaymentForm />)
    fillForm()

    fireEvent.click(saveButton())

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('El pago no es válido', expect.anything()))
    expect(toast.success).not.toHaveBeenCalled()
    expect(amountInput().value).toBe('15000')
  })

  it('shows a generic error when the action fails', async () => {
    vi.mocked(savePaymentAction).mockRejectedValue(new Error('network'))
    render(<PaymentForm />)
    fillForm()

    fireEvent.click(saveButton())

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('No se pudo guardar el pago. Intentá de nuevo.', expect.anything()))
    expect(amountInput().value).toBe('15000')
  })

  it('disables the button while saving', async () => {
    let finish: (value: { ok: true }) => void = () => {}
    vi.mocked(savePaymentAction).mockReturnValue(new Promise((resolve) => { finish = resolve }))
    render(<PaymentForm />)
    fillForm()

    fireEvent.click(saveButton())

    const button = await screen.findByRole('button', { name: 'Guardando...' })
    expect(button).toHaveProperty('disabled', true)
    fireEvent.click(button)
    expect(savePaymentAction).toHaveBeenCalledTimes(1)

    finish({ ok: true })
    await screen.findByRole('button', { name: 'Guardar' })
  })
})
