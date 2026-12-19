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
  CancelBody,
  ListAppointmentsQuery,
  PreviewResponse,
  toAppointmentResponse,
  toBookingRequest,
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
      'Re-checks under a lock and books technician and bay together. Pass the `technicianId` and `serviceBayId` from ' +
      'the preview to keep them; if they were taken meanwhile the answer is `409 sch.resource_unavailable` with a ' +
      'new suggestion in `params`. Without them the server picks.',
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
    'sch.no_qualified_technician',
    'sch.no_technician_free',
    'sch.no_service_bay_free',
    'sch.resource_unavailable',
    'core.idempotency_key_reused',
    'core.idempotency_request_in_progress',
    'sch.outside_opening_hours',
    'sch.start_time_not_allowed',
    'core.value_not_allowed',
  )
  async confirm(
    @Body({ schema: BookingBody }) body: BookingBody,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<AppointmentResponse> {
    // Checked by @Idempotent() before this runs (present, a UUID); stored with the appointment (D-35).
    const key = reply.request.headers['idempotency-key'];
    const appointment = await this.booking.confirm(toBookingRequest(body), typeof key === 'string' ? key : undefined);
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
