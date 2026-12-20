import { Body, Controller, Get, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiErrors, ApiOk, commandPath, Idempotent, itemCommandPath, itemPath } from '@plt/http';
import type { Page } from '@plt/paging';
import type { FastifyReply } from 'fastify';
import { BookingService } from '../domain/booking.service.js';
import {
  AppointmentIdParam,
  AppointmentPage,
  AppointmentResponse,
  BookingBody,
  ConfirmBody,
  CancelBody,
  ListAppointmentsQuery,
  PreviewResponse,
  toAppointmentResponse,
  toBookingRequest,
  toConfirmRequest,
  toPreviewResponse,
} from './appointment.dto.js';

/** Appointments (docs/modules/sch, HTTP API). Maps DTO ⇄ service and nothing else. */
@ApiTags('Scheduling (sch)')
@Controller('v1/sch')
export class AppointmentController {
  constructor(private readonly booking: BookingService) {}

  /** Dry run: `200` with `valid: false` when booking is not possible (no changes, ever). */
  @Post(commandPath('appointments', 'preview'))
  @HttpCode(200)
  @ApiOperation({
    summary: 'Preview a booking (dry run)',
    description:
      'Proposes the technician and service bay a confirm would take, or explains why booking is not possible ' +
      '(`valid: false` with `problems`). Never changes anything.',
  })
  @ApiOk(PreviewResponse)
  @ApiErrors('core.invalid_input', 'core.unreadable_request', 'core.not_found')
  async preview(@Body({ schema: BookingBody }) body: BookingBody): Promise<PreviewResponse> {
    return toPreviewResponse(await this.booking.preview(toBookingRequest(body)));
  }

  /** Confirm: `201` + `Location`; `Idempotency-Key` required (BR-SCH-10). */
  @Post('appointments')
  @HttpCode(201)
  @Idempotent()
  @ApiOperation({
    summary: 'Confirm a booking',
    description:
      'Books the `technicianId` and `serviceBayId` from the preview (both required, D-41): re-checks under a lock and ' +
      'books them together, never another pair. If either was taken meanwhile the answer is ' +
      '`409 sch.resource_unavailable` with a same-start suggestion in `params`; preview again to show it.',
  })
  @ApiOk(AppointmentResponse, {
    status: 201,
    description: 'Booked',
    headers: {
      Location: { description: 'URL of the new appointment', schema: { type: 'string' } },
      'Idempotent-Replayed': {
        description: '`true` when this is the stored answer of an earlier request',
        schema: { type: 'string', enum: ['true'] },
      },
    },
  })
  @ApiErrors(
    'core.invalid_input',
    'core.unreadable_request',
    'core.not_found',
    'sch.resource_unavailable',
    'sch.vehicle_already_booked',
    'core.idempotency_key_reused',
    'core.idempotency_request_in_progress',
    'sch.outside_opening_hours',
    'sch.start_time_not_allowed',
    'core.value_not_allowed',
  )
  async confirm(
    @Body({ schema: ConfirmBody }) body: ConfirmBody,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<AppointmentResponse> {
    // The Idempotency-Key is handled by @Idempotent() before this runs (D-25); a retry whose stored answer was lost
    // gets its booking back from the service by content (D-42).
    const appointment = await this.booking.confirm(toConfirmRequest(body));
    void reply.header('location', `/v1/sch/appointments/${appointment.id}`);
    return toAppointmentResponse(appointment);
  }

  @Get(itemPath('appointments'))
  @ApiOperation({ summary: 'One appointment' })
  @ApiOk(AppointmentResponse)
  @ApiErrors('core.invalid_input', 'core.not_found')
  async get(@Param('id', { schema: AppointmentIdParam }) id: string): Promise<AppointmentResponse> {
    return toAppointmentResponse(await this.booking.get(id));
  }

  @Get('appointments')
  @ApiOperation({
    summary: "A dealership's appointments by start time",
    description: 'Appointments starting in `[from, to)`; `from` defaults to now, `to` to `from` + 31 days (D-26).',
  })
  @ApiOk(AppointmentPage)
  @ApiErrors('core.invalid_input')
  async list(
    @Query({ schema: ListAppointmentsQuery }) query: ListAppointmentsQuery,
  ): Promise<Page<AppointmentResponse>> {
    const page = await this.booking.list(query);
    return { items: page.items.map(toAppointmentResponse), page: page.page };
  }

  @Post(itemCommandPath('appointments', 'cancel'))
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel an appointment (frees technician and bay)' })
  @ApiOk(AppointmentResponse)
  @ApiErrors(
    'core.invalid_input',
    'core.unreadable_request',
    'core.not_found',
    'core.status_change_not_allowed',
    'sch.appointment_already_started',
  )
  async cancel(
    @Param('id', { schema: AppointmentIdParam }) id: string,
    @Body({ schema: CancelBody }) body: CancelBody,
  ): Promise<AppointmentResponse> {
    return toAppointmentResponse(await this.booking.cancel(id, body.reason));
  }
}
