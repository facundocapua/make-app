import { CheckIcon, EditIcon } from '@/components/Icons'
import { timeOptions, zonedDateTime } from '@/utils/datetime'
import { formatDateComputer, formatDateTime, formatTime } from '@/utils/format'
import { useEffect, useState } from 'react'
import useEditInline from '../useEditInline'

type Props = {
  date: string
  onChange: (date: string) => void
}

export default function DateField ({ date, onChange }: Props) {
  const [onlyDate, setOnlyDate] = useState(formatDateComputer(date))
  const [onlyTime, setOnlyTime] = useState(formatTime(date))

  // Events created in Google Calendar keep an offset (-03:00), while the field produces UTC,
  // so both are compared in UTC or confirming an unchanged date would save it
  const instant = new Date(date)
  const value = Number.isNaN(instant.getTime()) ? date : instant.toISOString()
  const { editing, setNewValue, handleShowInput, handleConfirm } = useEditInline({ value, onChange })

  useEffect(() => {
    const newDate = zonedDateTime(onlyDate, onlyTime)
    // A date input being cleared or typed in gives an invalid date until it is complete
    if (!Number.isNaN(newDate.getTime())) setNewValue(newDate.toISOString())
  }, [onlyDate, onlyTime])

  if (!editing) {
    return (
      <div className='flex items-center gap-2 text-gray-200' onClick={handleShowInput}>
        <span className='p-1 w-[180px]'>{formatDateTime(date)}</span>
        <EditIcon className='w-5 h-5 ml-1 text-gray-200' />
      </div>
    )
  }

  return (
    <div className='flex items-center gap-2'>
      <div className='p-1 bg-gray-500 rounded-lg w-[210px] text-gray-200'>
        <input
          className="w-[120px] bg-gray-500 outline-hidden m-0 p-0 leading-none"
          onChange={(e) => setOnlyDate(e.target.value)}
          value={onlyDate}
          type='date'
        />
        <select className='ml-1 bg-gray-500 p-0 outline-hidden' value={onlyTime} onChange={(e) => setOnlyTime(e.target.value)}>
          { timeOptions.map((time) => (
            <option key={time} value={time}>{time}</option>
          )) }
        </select>
      </div>
      <button onClick={handleConfirm}>
        <CheckIcon className='w-5 h-5 ml-1 text-gray-200' />
      </button>
    </div>

  )
}
