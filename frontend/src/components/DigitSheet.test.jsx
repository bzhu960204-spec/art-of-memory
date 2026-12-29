import { describe, it, expect } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { KeypadRecallRows } from './DigitSheet'

function Sheet({ rows, rowLength, allowed }) {
  const [answers, setAnswers] = useState(Array(rows).fill(''))
  return <KeypadRecallRows answers={answers} rowLength={rowLength} allowed={allowed} onChange={setAnswers} />
}

describe('phone keypad for digit recall', () => {
  it('fills the selected row, moves on when it is full and erases back into the previous row', () => {
    render(<Sheet rows={2} rowLength={3} allowed={/[0-9]/} />)
    const keypad = screen.getByRole('group', { name: '数字键盘' })
    const press = (key) => fireEvent.click(within(keypad).getByRole('button', { name: key }))

    for (const d of ['3', '1', '4', '1']) press(d)
    expect(screen.getByTestId('row-0')).toHaveTextContent('314')
    expect(screen.getByTestId('row-1')).toHaveTextContent('1')

    press('退格')
    press('退格')
    press('退格')
    expect(screen.getByTestId('row-1').textContent.replace('▏', '')).toBe('')
    expect(screen.getByTestId('row-0')).toHaveTextContent('31')

    fireEvent.click(screen.getByRole('button', { name: '第 2 行' }))
    press('9')
    expect(screen.getByTestId('row-1')).toHaveTextContent('9')
  })

  it('offers only the digits the sheet allows, e.g. 0 and 1 for binary', () => {
    render(<Sheet rows={1} rowLength={30} allowed={/[01]/} />)
    const digits = within(screen.getByRole('group', { name: '数字键盘' })).getAllByRole('button')
      .map(b => b.textContent).filter(t => /^\d$/.test(t))

    expect(digits).toEqual(['1', '0'])
  })
})
