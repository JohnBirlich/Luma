#define NOMINMAX
#include <windows.h>
#include <wincrypt.h>
#include <wincodec.h>
#include <shlwapi.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.Media.Control.h>
#include <winrt/Windows.Storage.Streams.h>
#include <algorithm>
#include <chrono>
#include <cmath>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

using namespace winrt;
using namespace Windows::Foundation;
using namespace Windows::Media::Control;
using namespace Windows::Storage::Streams;
using Status = GlobalSystemMediaTransportControlsSessionPlaybackStatus;
using namespace std::chrono_literals;

template<class T> T waitFor(IAsyncOperation<T> const& op) {
    if (op.wait_for(1s) != AsyncStatus::Completed) { op.Cancel(); throw hresult_error(E_FAIL); }
    return op.GetResults();
}
struct Item {
    GlobalSystemMediaTransportControlsSession session{nullptr};
    hstring source,title,artist,album;
    IRandomAccessStreamReference art{nullptr};
    GlobalSystemMediaTransportControlsSessionPlaybackInfo state{nullptr};
    GlobalSystemMediaTransportControlsSessionTimelineProperties timeline{nullptr};
};
bool identity(bool same, Item const& a, Item const& b) {
    return same && !a.title.empty() && a.source==b.source && a.title==b.title && a.artist==b.artist && a.album==b.album;
}
bool sameTrack(Item const& a, Item const& b) { return identity(a.session && b.session && a.session==b.session,a,b); }
// A confirmed user-requested skip may carry the binding to the next recording,
// never to another Edge session, a metadata refresh, or a late observation.
bool provesSkip(bool single, bool sameSession, bool onTime, Item const& from, Item const& to) {
    return single && sameSession && onTime && from.source==to.source &&
        !from.title.empty() && !to.title.empty() &&
        (from.title!=to.title || (!from.artist.empty() && !to.artist.empty() && from.artist!=to.artist));
}
bool isEdge(hstring const& name) { return !_wcsicmp(name.c_str(),L"msedge.exe") || !_wcsicmp(name.c_str(),L"MSEdge"); }
GlobalSystemMediaTransportControlsSessionManager manager{nullptr};
Item current,bound;
int count=0, revision=0, artRevision=-1;
ULONGLONG refreshArtAt=0;
std::vector<uint8_t> lastArt;
hstring lastArtist,lastAlbum;
std::string artwork;
enum class Reply { none, pending, confirmed, unconfirmed, rejected, changed };
Reply reply=Reply::none;
struct Pending { std::string action; Item target; double position=0; ULONGLONG deadline=0; } pending;

double seconds(int64_t ticks) { return double(ticks)/10000000.; }
double position(Item const& t) { return t.timeline ? seconds(t.timeline.Position().count()) : 0.; }
double duration(Item const& t) { return t.timeline ? seconds(t.timeline.EndTime().count()) : 0.; }
Status status(Item const& t) { return t.state ? t.state.PlaybackStatus() : Status::Closed; }
Item read() {
    count=0; Item t;
    for(auto const& s:manager.GetSessions()) if(isEdge(s.SourceAppUserModelId())) { count++; t.session=s; }
    if(count!=1) return {};
    auto p=waitFor(t.session.TryGetMediaPropertiesAsync());
    if(!p || p.Title().empty()) return {};
    t.source=t.session.SourceAppUserModelId(); t.title=p.Title(); t.artist=p.Artist(); t.album=p.AlbumTitle();
    t.state=t.session.GetPlaybackInfo(); t.timeline=t.session.GetTimelineProperties(); t.art=p.Thumbnail();
    return t;
}
void update(Item const& next) {
    if ((current.session || next.session) && !sameTrack(current,next)) {
        revision++; artwork.clear(); refreshArtAt=GetTickCount64()+1250;
    }
    const auto now=GetTickCount64();
    const bool skip=pending.action=="next" || pending.action=="previous";
    const bool transferred=skip && sameTrack(bound,pending.target) && provesSkip(count==1,
        next.session && next.session==pending.target.session, now<pending.deadline, pending.target,next);
    if(transferred) bound=next;
    else if(bound.session && !sameTrack(bound,next)) { bound={}; pending={}; reply=Reply::changed; }
    if(!pending.action.empty()){
        const bool same=sameTrack(next,pending.target);
        bool confirmed=skip ? transferred : same && (
            pending.action=="pause" ? status(next)==Status::Paused :
            pending.action=="play" ? status(next)==Status::Playing :
            std::abs(position(next)-pending.position)<=2.5);
        if(confirmed || (!same && !skip) || now>=pending.deadline) {
            reply=confirmed?Reply::confirmed:Reply::unconfirmed; pending={};
        }
    }
    current=next;
}
void cover() {
    if(!current.art || GetTickCount64()<refreshArtAt || (!artwork.empty() && artRevision==revision)) return;
    refreshArtAt=GetTickCount64()+2500;
    try {
        auto stream=waitFor(current.art.OpenReadAsync());
        if(!stream || !stream.Size() || stream.Size()>1000000) return;
        const auto size=static_cast<uint32_t>(stream.Size());
        DataReader reader(stream.GetInputStreamAt(0));
        if(waitFor(reader.LoadAsync(size))!=size) return;
        std::vector<uint8_t> bytes(size); reader.ReadBytes(bytes);
        if(bytes==lastArt && (current.artist!=lastArtist || current.album!=lastAlbum || current.album.empty())) return;
        const char* mime=nullptr;
        if(size>=8 && bytes[0]==0x89 && bytes[1]==0x50 && bytes[2]==0x4e && bytes[3]==0x47) mime="image/png";
        else if(size>=3 && bytes[0]==0xff && bytes[1]==0xd8 && bytes[2]==0xff) mime="image/jpeg";
        if(!mime) return;
        com_ptr<IStream> memory; memory.attach(SHCreateMemStream(bytes.data(),size));
        if(!memory) return;
        com_ptr<IWICImagingFactory> factory;
        check_hresult(CoCreateInstance(CLSID_WICImagingFactory,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(factory.put())));
        com_ptr<IWICBitmapDecoder> decoder;
        check_hresult(factory->CreateDecoderFromStream(memory.get(),nullptr,WICDecodeMetadataCacheOnDemand,decoder.put()));
        com_ptr<IWICBitmapFrameDecode> frame; check_hresult(decoder->GetFrame(0,frame.put()));
        UINT w=0,h=0; check_hresult(frame->GetSize(&w,&h));
        if(!w || !h || w>2000 || h>2000) return;
        DWORD n=0;
        const auto flags=CRYPT_STRING_BASE64|CRYPT_STRING_NOCRLF;
        if(!CryptBinaryToStringA(bytes.data(),size,flags,nullptr,&n) || n<2) return;
        std::string b64(n,'\0');
        if(!CryptBinaryToStringA(bytes.data(),size,flags,b64.data(),&n)) return;
        b64.resize(n);
        artwork=std::string("data:")+mime+";base64,"+b64; artRevision=revision;
        lastArt=std::move(bytes); lastArtist=current.artist; lastAlbum=current.album;
    } catch(...) {}
}
std::string quoted(hstring const& value) {
    std::string out="\"";
    for(unsigned char c:to_string(value.size()>512?hstring(std::wstring_view(value.c_str(),512)):value)) {
        if(c=='"' || c=='\\') { out+='\\'; out+=c; }
        else if(c<32) out+=' ';
        else out+=c;
    }
    return out+'"';
}
void emit(int knownArt) {
    auto p=status(current); auto d=std::clamp(duration(current),0.,86400.);
    auto t=position(current);
    if(p==Status::Playing && current.timeline)
        t+=std::clamp(std::chrono::duration<double>(winrt::clock::now()-current.timeline.LastUpdatedTime()).count(),0.,12.);
    auto c=current.state?current.state.Controls():nullptr;
    const bool ready=pending.action.empty() && sameTrack(current,bound) && c;
    const char* statuses[]={"none","pending","confirmed","unconfirmed","rejected","changed"};
    std::cout << std::boolalpha << "{\"available\":" << bool(current.session) << ",\"ambiguous\":" << (count>1)
        << ",\"revision\":" << revision << ",\"title\":" << quoted(current.title) << ",\"artist\":" << quoted(current.artist)
        << ",\"bound\":" << sameTrack(current,bound) << ",\"status\":\""
        << (p==Status::Playing?"playing":p==Status::Paused?"paused":"unknown") << "\",\"position\":" << std::clamp(t,0.,d)
        << ",\"duration\":" << d << ",\"play\":" << (ready && p!=Status::Playing && c.IsPlayEnabled())
        << ",\"pause\":" << (ready && p==Status::Playing && c.IsPauseEnabled())
        << ",\"next\":" << (ready && c.IsNextEnabled()) << ",\"previous\":" << (ready && c.IsPreviousEnabled())
        << ",\"seek\":" << (ready && d>0 && c.IsPlaybackPositionEnabled())
        << ",\"result\":\"" << statuses[static_cast<int>(reply)] << "\",\"artRevision\":" << (artwork.empty()?-1:artRevision);
    if(!artwork.empty() && artRevision!=knownArt) std::cout << ",\"art\":\"" << artwork << '"';
    std::cout << "}\n" << std::flush;
}
int main(int argc,char** argv) {
    if(argc==2 && std::string(argv[1])=="--self-test") {
        Item a,b; a.source=b.source=L"msedge.exe"; a.title=b.title=L"Song";
        a.artist=b.artist=L"Artist"; a.album=b.album=L"Album";
        if(!identity(true,a,b) || identity(false,a,b) || isEdge(L"chrome.exe")) return 1;
        b.title=L"Other media"; if(identity(true,a,b)) return 2;
        b.title=a.title; b.album=L"Other album"; if(identity(true,a,b) || provesSkip(true,true,true,a,b)) return 3;
        b.title=L"Selected next recording";
        if(!provesSkip(true,true,true,a,b) || provesSkip(false,true,true,a,b) ||
           provesSkip(true,false,true,a,b) || provesSkip(true,true,false,a,b)) return 4;
        b.source=L"Other app"; return provesSkip(true,true,true,a,b)?5:0;
    }
    if(argc!=2 || std::string(argv[1])!="--stdio") return 2;
    try { init_apartment(apartment_type::multi_threaded); manager=waitFor(GlobalSystemMediaTransportControlsSessionManager::RequestAsync()); }
    catch(...) { return 3; }
    std::string line;
    while(std::getline(std::cin,line)) {
        if(line.size()>128) return 4;
        std::istringstream input(line);
        std::string command, extra;
        int expected=-1,knownArt=-1;
        double target=0;
        if(!(input>>command>>expected>>knownArt>>target) || (input>>extra)) return 4;
        try {
            update(read());
            if(command=="unbind"){ bound={}; pending={}; reply=Reply::none; }
            else if(command!="read" && pending.action.empty()){
                if(expected!=revision || !current.session) { bound={}; reply=Reply::changed; }
                else if(command=="bind"){ bound=current; reply=Reply::none; }
                else if(!sameTrack(current,bound) || !current.state) { bound={}; reply=Reply::changed; }
                else {
                    auto const c=current.state.Controls(); auto const p=status(current);
                    bool ok=false;
                    if(command=="play" && p!=Status::Playing && c.IsPlayEnabled()) ok=waitFor(current.session.TryPlayAsync());
                    else if(command=="pause" && p==Status::Playing && c.IsPauseEnabled()) ok=waitFor(current.session.TryPauseAsync());
                    else if(command=="next" && c.IsNextEnabled()) ok=waitFor(current.session.TrySkipNextAsync());
                    else if(command=="previous" && c.IsPreviousEnabled()) ok=waitFor(current.session.TrySkipPreviousAsync());
                    else if(command=="seek" && c.IsPlaybackPositionEnabled() && current.timeline &&
                        std::isfinite(target) && target>=0 && target<=duration(current) && target<=86400.)
                        ok=waitFor(current.session.TryChangePlaybackPositionAsync(static_cast<int64_t>(target*10000000.)));
                    if(ok) {
                        pending={command,current,target,GetTickCount64()+4500}; reply=Reply::pending;
                    } else reply=Reply::rejected;
                }
            }
            if(command=="read") cover();
        } catch(...) {
            update({}); bound={}; pending={}; reply=Reply::unconfirmed;
        }
        emit(knownArt);
    }
}
