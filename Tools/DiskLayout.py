format = "UDZO"
size = "32m"
files = [".build/Release/拼片.app", "Tools/安装说明.txt"]
symlinks = {"Applications": "/Applications"}
icon = ".build/App.icns"
background = ".build/Release/Install.png"
window_rect = ((160, 140), (660, 460))
icon_size = 88
text_size = 14
icon_locations = {
    "拼片.app": (161, 174),
    "Applications": (499, 174),
    "安装说明.txt": (515, 352),
}
hide_extensions = ["安装说明.txt"]
