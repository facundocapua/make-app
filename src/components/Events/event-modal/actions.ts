'use server'

import type { EventType } from '@/types/event'
import { randomUUID } from 'crypto'
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/utils/auth-options'
import type { UserSession } from '@/types/session'
import { CALENDAR_NAME, getCalendar } from '@/services/google'
import type { EventChanges } from '@/utils/event-validation'
import { getEventChangesError, pickEventChanges } from '@/utils/event-validation'
import { generateEventObject } from '@/utils/google'
import { deleteEvent, getEvent, updateEvent } from '@/services/google/events'
import { redirect } from 'next/navigation'
import { setNotification } from '@/components/toaster/toaster'
import { ALLOWED_IMAGE_TYPES, MAX_IMAGE_SIZE } from './upload-config'

const UPLOAD_URL_EXPIRATION_SECONDS = 300

const getClient = () => new S3Client({
  region: 'auto',
  endpoint: `https://${process.env.CLOUDFLARE_R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.CLOUDFLARE_R2_ACCESS_KEY ?? '',
    secretAccessKey: process.env.CLOUDFLARE_R2_SECRET_KEY ?? ''
  },
  // By default the SDK adds a checksum to presigned URLs, computed before the file is known
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED'
})

// Returns the bucket key only for URLs that belong to our bucket
const getPictureKey = (picture: string) => {
  const publicUrl = process.env.CLOUDFLARE_R2_PUBLIC_URL ?? ''
  if (!publicUrl || !picture.startsWith(`${publicUrl}/`)) return null

  const key = picture.slice(publicUrl.length + 1)
  return key && !key.includes('/') ? key : null
}

// Best effort: the action already has its outcome, and a failure here only leaves an unused file behind
const deleteOrphanedPicture = async (key: string) => {
  try {
    await getClient().send(new DeleteObjectCommand({
      Bucket: process.env.CLOUDFLARE_R2_BUCKET_NAME ?? '',
      Key: key
    }))
  } catch (e) {
    console.error(e)
  }
}

export const updateEventAction = async (eventId: EventType['id'], changes: EventChanges) => {
  const session = await getServerSession(authOptions) as UserSession
  if (!session) {
    throw new Error('Unauthorized')
  }
  const { accessToken } = session

  try {
    const allowedChanges = pickEventChanges(changes)
    const { id: calendarId } = await getCalendar({ name: CALENDAR_NAME, accessToken: String(accessToken) })
    const event = await getEvent({ calendarId, eventId, accessToken: String(accessToken) })

    const error = getEventChangesError(allowedChanges, event)
    if (error) {
      await setNotification({ type: 'error', message: error })
    } else {
      const eventData = generateEventObject({ ...event, ...allowedChanges })
      await updateEvent({ calendarId, event: { id: eventId, ...eventData }, accessToken: String(accessToken) })

      await setNotification({ type: 'success', message: 'Evento actualizado correctamente' })
    }
  } catch (e) {
    console.error(e)
    await setNotification({ type: 'error', message: 'No se pudo guardar el cambio. Intentá de nuevo.' })
  }

  redirect(`/event/${eventId}`)
}

export const getUploadUrlAction = async (type: string, size: number) => {
  const session = await getServerSession(authOptions) as UserSession
  if (!session) {
    throw new Error('Unauthorized')
  }

  const extension = Object.hasOwn(ALLOWED_IMAGE_TYPES, type) ? ALLOWED_IMAGE_TYPES[type] : null
  if (!extension || !Number.isInteger(size) || size <= 0 || size > MAX_IMAGE_SIZE) {
    throw new Error('Invalid file')
  }

  const key = `${randomUUID()}.${extension}`
  const uploadUrl = await getSignedUrl(
    getClient(),
    new PutObjectCommand({
      Bucket: process.env.CLOUDFLARE_R2_BUCKET_NAME ?? '',
      Key: key,
      ContentType: type,
      ContentLength: size
    }),
    {
      expiresIn: UPLOAD_URL_EXPIRATION_SECONDS,
      // The SDK leaves content-type out of the signature unless it is listed here
      signableHeaders: new Set(['content-type', 'content-length'])
    }
  )

  return { uploadUrl, publicUrl: `${process.env.CLOUDFLARE_R2_PUBLIC_URL}/${key}` }
}

export const updateEventPictureAction = async (eventId: EventType['id'], picture: string) => {
  const session = await getServerSession(authOptions) as UserSession
  if (!session) {
    throw new Error('Unauthorized')
  }
  const { accessToken } = session

  const key = getPictureKey(picture)
  if (!key) {
    throw new Error('Invalid picture URL')
  }

  let saved = false
  try {
    const { id: calendarId } = await getCalendar({ name: CALENDAR_NAME, accessToken: String(accessToken) })
    const event = await getEvent({ calendarId, eventId, accessToken: String(accessToken) })
    const eventData = generateEventObject({ ...event, picture })
    await updateEvent({ calendarId, event: { id: eventId, ...eventData }, accessToken: String(accessToken) })
    saved = true
  } catch (e) {
    console.error(e)
    // The file is already in the bucket, and without this no event would ever point to it
    await deleteOrphanedPicture(key)
  }

  // Outside the try, so a failure here can't delete a picture the event already points to
  await setNotification(saved
    ? { type: 'success', message: 'Imagen subida correctamente' }
    : { type: 'error', message: 'Error al subir la imagen' })
  redirect(`/event/${eventId}`)
}

export const deletePictureAction = async (eventId: EventType['id']) => {
  const session = await getServerSession(authOptions) as UserSession
  if (!session) {
    throw new Error('Unauthorized')
  }
  const { accessToken } = session

  const calendar = await getCalendar({ name: CALENDAR_NAME, accessToken: String(accessToken) })
  const { id: calendarId } = calendar
  try {
    // The key comes from the stored event, never from the client
    const event = await getEvent({ calendarId, eventId, accessToken: String(accessToken) })
    const key = getPictureKey(event.picture ?? '')
    if (!key) {
      throw new Error('Invalid picture URL')
    }

    await getClient().send(new DeleteObjectCommand({
      Bucket: process.env.CLOUDFLARE_R2_BUCKET_NAME ?? '',
      Key: key
    }))

    const eventData = generateEventObject({ ...event, picture: '' })
    await updateEvent({ calendarId, event: { id: eventId, ...eventData }, accessToken: String(accessToken) })
    await setNotification({ type: 'success', message: 'Imagen eliminada correctamente' })
  } catch (e) {
    await setNotification({ type: 'error', message: 'Error al eliminar la imagen' })
    console.error(e)
  }

  redirect(`/event/${eventId}`)
}

export const deleteItem = async (eventId: EventType['id']) => {
  const session = await getServerSession(authOptions) as UserSession
  if (!session) {
    throw new Error('Unauthorized')
  }
  const { accessToken } = session

  let picture = ''
  try {
    const { id: calendarId } = await getCalendar({ name: CALENDAR_NAME, accessToken: String(accessToken) })
    const event = await getEvent({ calendarId, eventId, accessToken: String(accessToken) })
    picture = event.picture ?? ''
    await deleteEvent({ calendarId, eventId, accessToken: String(accessToken) })
  } catch (e) {
    console.error(e)
    return { ok: false }
  }

  const key = getPictureKey(picture)
  if (key) {
    await deleteOrphanedPicture(key)
  }

  return { ok: true }
}
