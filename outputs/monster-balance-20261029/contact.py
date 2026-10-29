# 读取预览尺寸，按章节生成便于逐张复核的联系图。
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
# 每章十张波次表均保留完整表头与前五行，按两列排列。
root=Path('outputs/monster-balance-20261029/previews')
for chapter in range(20):
    ids=range(chapter*10+1,chapter*10+11)
    images=[Image.open(root/f'spawnWaveData{i}-after.png').convert('RGB') for i in ids]
    width=max(image.width for image in images)
    height=max(image.height for image in images)+25
    sheet=Image.new('RGB',(width*2,height*5),'white')
    draw=ImageDraw.Draw(sheet)
    for index,(id,image) in enumerate(zip(ids,images)):
        x=(index%2)*width
        y=(index//2)*height
        draw.text((x+5,y+3),f'Level {id}',fill='black')
        sheet.paste(image,(x,y+25))
    sheet.save(root/f'chapter-{chapter+1}.png')
print('20张章节联系图已生成')

