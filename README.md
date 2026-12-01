# Moje E2

Dodatek do Margonem: wszystkie timery E2 w jednym małym okienku – z **Minutnika** i z **Lootloga** – z kolorem świata, animowaną grafiką moba i przelogowaniem jednym kliknięciem.

## Instalacja

1. Zainstaluj w przeglądarce [Tampermonkey](https://www.tampermonkey.net/).
2. Kliknij: **[➜ Zainstaluj Moje E2](https://raw.githubusercontent.com/Maatras/Mojee2/main/moje-e2.user.js)**
3. Tampermonkey pokaże okno instalacji – kliknij **Zainstaluj**.
4. Odśwież grę.

Aktualizacje przychodzą same (Tampermonkey sprawdza je co jakiś czas). Żeby sprawdzić od razu: ikona Tampermonkey → *Narzędzia* → *Sprawdź aktualizacje*.

> W Chrome/Edge może być potrzebne włączenie **trybu dewelopera** w rozszerzeniach (albo „Zezwalaj na skrypty użytkownika” w ustawieniach Tampermonkey) – bez tego Tampermonkey nie uruchamia skryptów.

## Co potrafi

- **Timery E2 z Minutnika** – wystarczy raz otworzyć Minutnik, potem okienko działa samo.
  Kolor czasu: biały = czeka, pomarańczowy = trwa resp, czerwony = 30 s po respie.
- **Klik w timer** = przelogowanie na postać, która go ustawiła (oficjalne „Przeloguj”).
- **Po zbiciu E2** timer sam liczy się od nowa (`~` = czas wyliczony, Minutnik go potwierdzi).
- **„Chcę bić”** – lista wszystkich E2 do zaznaczenia. Zaznaczone E2 pokazują się też z **Lootloga**
  (z Lootloga zainstalowanego w grze – bez żadnych kluczy; każdy widzi swoje organizacje).
- **Timer z Lootloga** pokazuje małe ludziki Twoich postaci z tego świata (od 10 lvl niżej do 30 lvl wyżej niż E2) – klik w ludzika = przelogowanie.
- **♥** – widok kompaktowy w dwóch kolumnach.
- Filtr świata, przeciąganie, zmiana rozmiaru (prawy dolny róg), zwijanie – wszystko zapamiętywane dla każdego serwera i postaci.
- Działa na każdym świecie – światy i ich kolory wykrywa sam.

## Ustawienia

Na początku pliku (`CONFIG`) można zmienić m.in.:

| Ustawienie | Domyślnie | Co robi |
| --- | --- | --- |
| `after` | `30` | ile sekund po respie timer jeszcze wisi na czerwono |
| `lvlBelow` / `lvlAbove` | `10` / `30` | zakres poziomów postaci przy timerach z Lootloga |
| `charsMax` / `charsMaxCompact` | `3` / `2` | ile ludzików mieści się w timerze |
| `worlds` | Ertill niebieski, Nubes różowy | kolor i literka świata |

Uwaga: zmiany w pliku znikną przy aktualizacji.

---
Autor: Matras · grafiki E2: margoworld.pl / serwer grafik Margonem
