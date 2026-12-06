import { Controller, Get, Header, Inject, NotFoundException, Param, ParseUUIDPipe } from '@nestjs/common';
import { Public } from 'src/platform/auth/public.decorator';
import { ExpeditionBoardService } from '../application/expedition-board.service';

@Public()
@Controller('public/expedition-board')
export class PublicExpeditionBoardController {
  constructor(
    @Inject(ExpeditionBoardService)
    private readonly expeditionBoardService: ExpeditionBoardService,
  ) {}

  @Public()
  @Get(':code')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  async open(@Param('code', new ParseUUIDPipe()) code: string) {
    const board = await this.expeditionBoardService.openPublic(code);
    if (!board) {
      throw new NotFoundException('Este endereço da sala não existe.');
    }
    return board;
  }
}
