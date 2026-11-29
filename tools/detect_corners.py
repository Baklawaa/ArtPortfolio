# Detects the 4 corners of a dark canvas photographed on a light wall.
import sys, numpy as np
from PIL import Image, ImageOps
from scipy import ndimage
im = ImageOps.exif_transpose(Image.open(sys.argv[1])).convert('RGB')
a = np.asarray(im).astype(np.float32)/255
lum = a.mean(2)
mask = lum < float(sys.argv[2]) if len(sys.argv)>2 else lum < 0.45
mask = ndimage.binary_opening(mask, iterations=4)
lab, n = ndimage.label(mask)
sizes = ndimage.sum(mask, lab, range(1, n+1))
big = lab == (np.argmax(sizes)+1)
big = ndimage.binary_fill_holes(big)
ys, xs = np.nonzero(big)
pts = np.stack([xs, ys], 1).astype(np.float64)
s = pts.sum(1); d = pts[:,0]-pts[:,1]
tl = pts[s.argmin()]; br = pts[s.argmax()]; tr = pts[d.argmax()]; bl = pts[d.argmin()]
print('size', im.size)
print('TL', tl, 'TR', tr, 'BR', br, 'BL', bl)
Image.fromarray((big*255).astype(np.uint8)).resize((im.size[0]//4, im.size[1]//4)).save(sys.argv[3])
