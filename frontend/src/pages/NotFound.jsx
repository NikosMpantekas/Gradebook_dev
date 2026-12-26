import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Home, ArrowLeft, FileX } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';

const NotFound = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-dvh flex flex-col font-sans bg-zinc-950 text-zinc-100 relative overflow-hidden">
      {/* Background dot grid */}
      <div
        className="absolute inset-0 z-0 pointer-events-none"
        style={{
          backgroundImage: `radial-gradient(#27272a 1px, transparent 1px)`,
          backgroundSize: "32px 32px",
        }}
      />

      {/* Header */}
      <header className="relative z-10 w-full p-6 flex justify-between items-center">
        <a
          href="/home"
          className="flex items-center gap-2 group no-underline hover:no-underline"
        >
          <img
            src="/logo-transparent.png"
            alt="GradeBook Logo"
            className="w-9 h-9 object-contain transition-transform group-hover:scale-105"
          />
          <span className="text-2xl font-serif font-bold tracking-tight text-white">
            GradeBook
          </span>
        </a>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 relative z-10">
        <div className="w-full max-w-2xl">
          <Card className="bg-transparent border-none shadow-none overflow-hidden">
            <CardContent className="p-8 md:p-12 text-center space-y-8">
              {/* Icon */}
              <div className="flex justify-center">
                <div className="size-20 rounded-3xl bg-zinc-500/10 text-zinc-400 flex items-center justify-center">
                  <FileX className="size-10" />
                </div>
              </div>

              {/* Message */}
              <div className="space-y-3">
                <h1 className="text-3xl md:text-5xl font-serif font-bold tracking-tight text-white leading-tight">
                  404
                </h1>

                <p className="text-base md:text-lg max-w-lg mx-auto leading-relaxed text-zinc-400">
                  Η σελίδα που αναζητάτε δεν υπάρχει ή έχει μετακινηθεί.
                </p>
              </div>

              {/* CTA Buttons */}
              <div className="pt-4 flex flex-col sm:flex-row gap-3 justify-center">
                <Button
                  size="lg"
                  onClick={() => navigate('/')}
                  className="rounded-full px-8 h-12 text-base font-semibold bg-zinc-100 text-zinc-950 hover:bg-zinc-200"
                >
                  <Home className="size-4 mr-2" />
                  Αρχική Σελίδα
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  onClick={() => navigate(-1)}
                  className="rounded-full px-8 h-12 text-base font-semibold border-zinc-800 hover:bg-zinc-900 text-zinc-300 bg-transparent flex items-center"
                >
                  <ArrowLeft className="size-4 mr-2" />
                  Επιστροφή
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 w-full p-6 text-center">
        <p className="text-xs text-zinc-600">
          © {new Date().getFullYear()} GradeBook
        </p>
      </footer>
    </div>
  );
};

export default NotFound;
