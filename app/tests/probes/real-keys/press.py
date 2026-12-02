# Sends real X key events (XTest) to the display in $DISPLAY: argv[1] like "ctrl+r"; pointer first moved to x y (argv[2], argv[3]).
import ctypes, sys, time
x11 = ctypes.CDLL('libX11.so.6'); xtst = ctypes.CDLL('libXtst.so.6')
x11.XOpenDisplay.restype = ctypes.c_void_p
x11.XStringToKeysym.restype = ctypes.c_ulong
x11.XKeysymToKeycode.restype = ctypes.c_ubyte
x11.XKeysymToKeycode.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
display = x11.XOpenDisplay(None)
assert display, 'no display'
names = {'ctrl': 'Control_L', 'shift': 'Shift_L', 'alt': 'Alt_L'}
keys = [names.get(k, k) for k in sys.argv[1].split('+')]
xtst.XTestFakeMotionEvent(ctypes.c_void_p(display), 0, int(sys.argv[2]), int(sys.argv[3]), 0)
x11.XFlush(ctypes.c_void_p(display)); time.sleep(0.2)
codes = [x11.XKeysymToKeycode(ctypes.c_void_p(display), x11.XStringToKeysym(k.encode())) for k in keys]
for code in codes: xtst.XTestFakeKeyEvent(ctypes.c_void_p(display), code, 1, 0); x11.XFlush(ctypes.c_void_p(display)); time.sleep(0.05)
for code in reversed(codes): xtst.XTestFakeKeyEvent(ctypes.c_void_p(display), code, 0, 0); x11.XFlush(ctypes.c_void_p(display)); time.sleep(0.05)
x11.XFlush(ctypes.c_void_p(display))
