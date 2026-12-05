import { Controller, Get, Header, Inject, NotFoundException, Param, ParseUUIDPipe, StreamableFile } from '@nestjs/common';
import { Public } from 'src/platform/auth/public.decorator';
import { FloorBoardService } from '../application/floor-board.service';

@Public()
@Controller('public/floor-board')
export class PublicFloorBoardController {
  constructor(
    @Inject(FloorBoardService)
    private readonly floorBoardService: FloorBoardService,
  ) {}

  @Public()
  @Get(':code')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  async open(@Param('code', new ParseUUIDPipe()) code: string) {
    const board = await this.floorBoardService.openPublic(code);
    if (!board) {
      throw new NotFoundException('Este endereço da sala não existe.');
    }
    return board;
  }

  @Public()
  @Get(':code/portrait/:userId')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  @Header('Cache-Control', 'private, max-age=300')
  async portrait(
    @Param('code', new ParseUUIDPipe()) code: string,
    @Param('userId', new ParseUUIDPipe()) userId: string,
  ) {
    const image = await this.floorBoardService.portrait(code, userId);
    if (!image) {
      throw new NotFoundException('Foto não encontrada.');
    }
    return new StreamableFile(Buffer.from(image.contentBase64, 'base64'), {
      type: image.mimeType,
      disposition: 'inline',
    });
  }
}