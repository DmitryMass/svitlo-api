import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { SvitloController } from './svitlo.controller';
import { SvitloService } from './svitlo.service';

describe('SvitloController', () => {
  let controller: SvitloController;
  const service = {
    getPlannedOutages: jest.fn(),
    getProbableOutages: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      controllers: [SvitloController],
      providers: [{ provide: SvitloService, useValue: service }],
    }).compile();
    controller = module.get(SvitloController);
  });

  it.each([301, 303])('forwards both requests for %i', async (id) => {
    await controller.getPlannedOutages(id);
    await controller.getProbableOutages(id);
    expect(service.getPlannedOutages).toHaveBeenCalledWith(id);
    expect(service.getProbableOutages).toHaveBeenCalledWith(id);
  });

  it('rejects other regions before contacting YASNO', async () => {
    await expect(controller.getPlannedOutages(902)).rejects.toThrow(
      BadRequestException,
    );
    await expect(controller.getProbableOutages(302)).rejects.toThrow(
      BadRequestException,
    );
    expect(service.getPlannedOutages).not.toHaveBeenCalled();
    expect(service.getProbableOutages).not.toHaveBeenCalled();
  });
});
